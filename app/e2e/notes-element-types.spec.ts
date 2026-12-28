import { expect, type Page, test } from "@playwright/test";
import {
  fdxDocument,
  importFdx,
  moveCaretInParagraph,
  openFreshDraft,
  paragraphs,
  renderedParagraphs,
  selectAcrossParagraphs,
  selectAnnotatable,
} from "./helpers";

const ACTION = "Mara opens the door.";
const CHARACTER = "MARA";
const DIALOGUE = "We need to go.";

const noteCards = (page: Page) => page.locator(".note-card");
const quotes = (page: Page) => page.locator(".note-card blockquote");
const notesTab = (page: Page) => page.getByRole("tab", { name: /^Notes/ });
const titleInput = (page: Page) => page.getByLabel("Screenplay title");
const editors = (page: Page) => page.locator(".paragraph-editor[data-paragraph-id]");
const backdrops = (page: Page) => page.locator(".annotation-backdrop");
const texts = async (page: Page) => (await renderedParagraphs(page)).map(({ text }) => text);
const types = async (page: Page) => (await renderedParagraphs(page)).map(({ type }) => type);
const typeSelect = (page: Page, index: number) =>
  paragraphs(page).nth(index).locator("select.element-type-select");

/** A paragraph's marked backdrop spans, as `{ className, text }`, skipping unmarked text. */
const marks = (page: Page, paragraph: number) =>
  paragraphs(page)
    .nth(paragraph)
    .locator(".annotation-backdrop span[class]")
    .evaluateAll((spans) =>
      spans
        .filter((span) => span.className)
        .map((span) => ({ className: span.className, text: span.textContent })),
    );

/**
 * Compares a paragraph's first marked backdrop span with the same text range in its editor, and
 * returns the largest distance in pixels between their first boxes' edges.
 */
const markOffset = (page: Page, paragraph: number) =>
  paragraphs(page)
    .nth(paragraph)
    .evaluate((element) => {
      const backdrop = element.querySelector(".annotation-backdrop");
      const editor = element.querySelector(".paragraph-editor");
      const span = backdrop?.querySelector("span[class]:not([class=''])");
      if (!backdrop || !editor || !span) return Number.POSITIVE_INFINITY;
      const before = document.createRange();
      before.setStart(backdrop, 0);
      before.setEndBefore(span);
      const start = before.toString().length;
      const end = start + (span.textContent || "").length;
      const range = document.createRange();
      const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
      let offset = 0;
      for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text) {
        const next = offset + node.length;
        if (start >= offset && start < next) range.setStart(node, start - offset);
        if (end > offset && end <= next) {
          range.setEnd(node, end - offset);
          break;
        }
        offset = next;
      }
      const first = (rects: DOMRectList) => Array.from(rects).find((rect) => rect.width > 0);
      const mark = first(span.getClientRects());
      const text = first(range.getClientRects());
      if (!mark || !text) return Number.POSITIVE_INFINITY;
      return Math.max(
        Math.abs(mark.left - text.left),
        Math.abs(mark.top - text.top),
        Math.abs(mark.right - text.right),
        Math.abs(mark.bottom - text.bottom),
      );
    });

/**
 * Waits past the end of the note's undo step: `addAnnotation` leaves it open, so an edit made
 * right after adding a note would merge into the same step.
 */
const settle = (page: Page) => page.waitForTimeout(1500);

async function switchMode(page: Page, mode: "Write" | "Annotate") {
  await page.getByRole("tablist", { name: "Mode" }).getByRole("tab", { name: mode }).click();
}

async function expectNotesCount(page: Page, count: number) {
  await expect(notesTab(page).locator("span")).toHaveText(String(count));
  await expect(noteCards(page)).toHaveCount(count);
}

/** Selects `[start, end)` of a paragraph in Annotate mode and saves a note with `tool`. */
async function addNote(
  page: Page,
  tool: "Highlight" | "Strike",
  paragraph: number,
  start: number,
  end: number,
) {
  await page.getByRole("button", { name: tool, exact: true }).click();
  await selectAnnotatable(page, { paragraph, offset: start }, { paragraph, offset: end });
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByPlaceholder("Add context for collaborators…").fill(`${tool} note`);
  await dialog.getByRole("button", { name: "Sign and add" }).click();
  await expect(dialog).toBeHidden();
}

/** Imports a script, waits for it to render, and switches to Annotate mode. */
async function openScript(page: Page, title: string, script: { type: string; text: string }[]) {
  await openFreshDraft(page);
  await importFdx(page, `${title}.fdx`, fdxDocument(script));
  await expect.poll(() => renderedParagraphs(page)).toHaveLength(script.length);
  await expect(titleInput(page)).toHaveValue(title);
  await switchMode(page, "Annotate");
}

/** Reloads past the edit commit debounce and waits for the script to render again. */
async function reload(page: Page, count: number) {
  await page.waitForTimeout(600);
  await page.reload();
  await expect.poll(() => renderedParagraphs(page)).toHaveLength(count);
}

const HIGHLIGHT = { className: "annotation-highlight", text: "opens the door" };

/** An Action and a Dialogue, with a Highlight on the Action's `opens the door`, in Write mode. */
async function openHighlightedAction(page: Page) {
  await openScript(page, "Door", [
    { type: "Action", text: ACTION },
    { type: "Dialogue", text: DIALOGUE },
  ]);
  await addNote(page, "Highlight", 0, 5, 19);
  await expectNotesCount(page, 1);
  await switchMode(page, "Write");
  await settle(page);
}

test("Tab from a highlighted Action to Character keeps the note through Undo, Redo and a reload", async ({
  page,
}) => {
  await openHighlightedAction(page);
  const expectNote = async (type: string) => {
    await expect.poll(async () => (await types(page))[0]).toBe(type);
    expect(await texts(page)).toEqual([ACTION, DIALOGUE]);
    await expectNotesCount(page, 1);
    await expect(quotes(page)).toHaveText(["opens the door"]);
    await expect.poll(() => marks(page, 0)).toEqual([HIGHLIGHT]);
  };

  await editors(page).first().click();
  await moveCaretInParagraph(page, "end");
  await page.keyboard.press("Tab");
  await expectNote("character");
  await settle(page);

  await page.keyboard.press("ControlOrMeta+z");
  await expectNote("action");
  await settle(page);

  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expectNote("character");

  await reload(page, 2);
  await expectNote("character");
});

test.describe("changing a noted Character's type with the element-type select", () => {
  for (const type of [
    "action",
    "transition",
    "parenthetical",
    "dialogue",
    "scene-heading",
    "shot",
    "general",
  ]) {
    test(`to ${type} keeps its Strike note lined up with the text`, async ({ page }) => {
      await openScript(page, "Mara", [
        { type: "Action", text: ACTION },
        { type: "Character", text: CHARACTER },
        { type: "Dialogue", text: DIALOGUE },
      ]);
      // `AR` of `MARA`.
      await addNote(page, "Strike", 1, 1, 3);
      await expectNotesCount(page, 1);
      await switchMode(page, "Write");
      await settle(page);
      const strike = [{ className: "annotation-strikethrough", text: "AR" }];
      await expect.poll(() => marks(page, 1)).toEqual(strike);
      await expect.poll(() => markOffset(page, 1)).toBeLessThanOrEqual(1);

      await typeSelect(page, 1).selectOption(type, { force: true });

      await expect.poll(async () => (await types(page))[1]).toBe(type);
      expect(await texts(page)).toEqual([ACTION, CHARACTER, DIALOGUE]);
      await expectNotesCount(page, 1);
      await expect(quotes(page)).toHaveText(["AR"]);
      await expect.poll(() => marks(page, 1)).toEqual(strike);
      await expect.poll(() => markOffset(page, 1)).toBeLessThanOrEqual(1);

      await reload(page, 3);
      expect((await types(page))[1]).toBe(type);
      await expect.poll(() => marks(page, 1)).toEqual(strike);
      await expect.poll(() => markOffset(page, 1)).toBeLessThanOrEqual(1);
    });
  }
});

test("Enter at the start of a noted paragraph keeps the note on its text", async ({ page }) => {
  await openHighlightedAction(page);

  await selectAcrossParagraphs(page, [0, 0], [0, 0]);
  await page.keyboard.press("Enter");
  await expect.poll(() => texts(page)).toEqual(["", ACTION, DIALOGUE]);
  await expectNotesCount(page, 1);
  await expect(quotes(page)).toHaveText(["opens the door"]);
  await expect.poll(() => marks(page, 1)).toEqual([HIGHLIGHT]);
  await expect.poll(() => marks(page, 0)).toEqual([]);
  await settle(page);

  // Typing before the note in the moved paragraph shifts it along with its text.
  await selectAcrossParagraphs(page, [1, 0], [1, 0]);
  await page.keyboard.type("Now ");
  await expect.poll(() => texts(page)).toEqual(["", `Now ${ACTION}`, DIALOGUE]);
  await expect(quotes(page)).toHaveText(["opens the door"]);
  await expect.poll(() => marks(page, 1)).toEqual([HIGHLIGHT]);
  await settle(page);

  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => texts(page)).toEqual(["", ACTION, DIALOGUE]);
  await settle(page);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => texts(page)).toEqual([ACTION, DIALOGUE]);
  await expectNotesCount(page, 1);
  await expect(quotes(page)).toHaveText(["opens the door"]);
  await expect.poll(() => marks(page, 0)).toEqual([HIGHLIGHT]);
});

test("an Annotate selection across an empty paragraph and a line break notes only the paragraphs with text", async ({
  page,
}) => {
  await openScript(page, "Gap", [
    { type: "Action", text: ACTION },
    { type: "Dialogue", text: "We need" },
  ]);
  await switchMode(page, "Write");
  // An import drops empty paragraphs, so add the empty one after the Action by pressing Enter.
  await editors(page).first().click();
  await moveCaretInParagraph(page, "end");
  await page.keyboard.press("Enter");
  await expect.poll(() => texts(page)).toEqual([ACTION, "", "We need"]);
  await editors(page).nth(2).click();
  await moveCaretInParagraph(page, "end");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("to go.");
  await expect.poll(() => texts(page)).toEqual([ACTION, "", "We need\nto go."]);
  await page.waitForTimeout(600);
  await switchMode(page, "Annotate");

  await page.getByRole("button", { name: "Highlight", exact: true }).click();
  // From `opens` in the Action to the end of the Dialogue.
  await selectAnnotatable(
    page,
    { paragraph: 0, offset: 5 },
    { paragraph: 2, offset: "We need\nto go.".length },
  );
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByPlaceholder("Add context for collaborators…").fill("Across the gap");
  await dialog.getByRole("button", { name: "Sign and add" }).click();
  await expect(dialog).toBeHidden();

  await expectNotesCount(page, 2);
  // The stored quote keeps the line break; the note card renders it as a space.
  expect((await quotes(page).allInnerTexts()).sort()).toEqual([
    "We need to go.",
    "opens the door.",
  ]);
  await expect.poll(() => marks(page, 1)).toEqual([]);
});

test("Hide notes in Write mode does not hide Annotate marks and is not remembered", async ({
  page,
}) => {
  await openHighlightedAction(page);
  await expect(backdrops(page)).not.toHaveCount(0);

  await page.getByRole("button", { name: "Hide notes" }).click();
  await expect(backdrops(page)).toHaveCount(0);

  await switchMode(page, "Annotate");
  await expect.poll(() => marks(page, 0)).toEqual([HIGHLIGHT]);

  await switchMode(page, "Write");
  await expect(page.getByRole("button", { name: "Show notes" })).toBeVisible();
  await expect(backdrops(page)).toHaveCount(0);
  await expectNotesCount(page, 1);

  await reload(page, 2);
  await expect(page.getByRole("button", { name: "Hide notes" })).toBeVisible();
  await expect.poll(() => marks(page, 0)).toEqual([HIGHLIGHT]);
});
