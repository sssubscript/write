import { expect, type Page, test } from "@playwright/test";
import {
  fdxDocument,
  importFdx,
  openFreshDraft,
  paragraphs,
  renderedParagraphs,
  selectAcrossParagraphs,
  selectAnnotatable,
  writeClipboard,
} from "./helpers";

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

const FIRST = "Mara opens the door.";
const SECOND = "Rain hammers the window.";
const THIRD = "End.";
const SCENE = [FIRST, SECOND, THIRD];
const HIGHLIGHT = "opens the door";
const COMMENT = "Rain";

const noteCards = (page: Page) => page.locator(".note-card");
const quotes = (page: Page) => page.locator(".note-card blockquote");
const notesTab = (page: Page) => page.getByRole("tab", { name: /^Notes/ });
const titleInput = (page: Page) => page.getByLabel("Screenplay title");
const editors = (page: Page) => page.locator(".paragraph-editor[data-paragraph-id]");
const texts = async (page: Page) => (await renderedParagraphs(page)).map(({ text }) => text);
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
const highlight = (text: string) => ({ className: "annotation-highlight", text });
const comment = (text: string) => ({ className: "annotation-comment", text });

/**
 * Waits past the end of the latest undo step: `addAnnotation` and edits leave it open, so an
 * edit made right after would merge into the same step.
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
  tool: "Highlight" | "Comment",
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

/** The three Action paragraphs, with a Highlight on `opens the door` and a Comment on `Rain`. */
async function openNotedScene(page: Page) {
  await openScript(
    page,
    "Rain",
    SCENE.map((text) => ({ type: "Action", text })),
  );
  await addNote(page, "Highlight", 0, 5, 19);
  await addNote(page, "Comment", 1, 0, 4);
  await expectNotesCount(page, 2);
  await switchMode(page, "Write");
  await settle(page);
}

/** Selects `[start, end)` within one paragraph. */
const select = (page: Page, paragraph: number, start: number, end: number) =>
  selectAcrossParagraphs(page, [paragraph, start], [paragraph, end]);

/** Pastes `text` as plain text over the current selection. */
async function pastePlain(page: Page, text: string) {
  await writeClipboard(page, { "text/plain": text });
  await page.keyboard.press("ControlOrMeta+v");
}

const undo = (page: Page) => page.keyboard.press("ControlOrMeta+z");
const redo = (page: Page) => page.keyboard.press("ControlOrMeta+Shift+z");

/** Expects the paragraph texts and the notes' quotes, in any order. */
async function expectState(page: Page, expected: string[], expectedQuotes: string[]) {
  await expect.poll(() => texts(page)).toEqual(expected);
  await expectNotesCount(page, expectedQuotes.length);
  await expect
    .poll(async () => (await quotes(page).allTextContents()).sort())
    .toEqual([...expectedQuotes].sort());
}

/** The untouched scene: both paragraphs and both notes as `openNotedScene` left them. */
async function expectOriginal(page: Page) {
  await expectState(page, SCENE, [HIGHLIGHT, COMMENT]);
  expect(await marks(page, 0)).toEqual([highlight(HIGHLIGHT)]);
  expect(await marks(page, 1)).toEqual([comment(COMMENT)]);
}

/** Reloads past the edit commit debounce and waits for the script to render again. */
async function reload(page: Page, count: number) {
  await page.waitForTimeout(600);
  await page.reload();
  await expect.poll(() => renderedParagraphs(page)).toHaveLength(count);
}

test.describe("cut over noted text", () => {
  test("cutting part of a highlight shrinks its quote, and Undo restores it", async ({ page }) => {
    await openNotedScene(page);
    const cut = ["Mara the door.", SECOND, THIRD];

    // `opens ` at the start of the highlight.
    await select(page, 0, 5, 11);
    await page.keyboard.press("ControlOrMeta+x");
    await expectState(page, cut, ["the door", COMMENT]);
    expect(await marks(page, 0)).toEqual([highlight("the door")]);

    await reload(page, 3);
    await expectState(page, cut, ["the door", COMMENT]);
    expect(await marks(page, 0)).toEqual([highlight("the door")]);

    await editors(page).first().click();
    await undo(page);
    await expectOriginal(page);

    await reload(page, 3);
    await expectOriginal(page);
  });

  test("cutting a whole highlight removes it, and Undo and Redo toggle it", async ({ page }) => {
    await openNotedScene(page);
    const cut = ["Mara .", SECOND, THIRD];
    const expectCut = async () => {
      await expectState(page, cut, [COMMENT]);
      expect(await marks(page, 0)).toEqual([]);
    };

    await select(page, 0, 5, 19);
    await page.keyboard.press("ControlOrMeta+x");
    await expectCut();
    await settle(page);

    await undo(page);
    await expectOriginal(page);
    await settle(page);

    await redo(page);
    await expectCut();
    await settle(page);

    await reload(page, 3);
    await expectCut();

    await editors(page).first().click();
    await undo(page);
    await expectOriginal(page);

    await reload(page, 3);
    await expectOriginal(page);
  });

  test("Cmd/Ctrl+A then Cut removes every note, and Undo restores them", async ({ page }) => {
    await openNotedScene(page);

    await editors(page).nth(1).click();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("ControlOrMeta+x");
    await expectNotesCount(page, 0);
    await expect.poll(() => texts(page)).not.toContain(FIRST);
    const cut = await texts(page);
    expect(cut.join("")).toBe("");

    await reload(page, cut.length);
    await expectState(page, cut, []);

    await editors(page).first().click();
    await undo(page);
    await expectOriginal(page);

    await reload(page, 3);
    await expectOriginal(page);
  });

  test("cutting across paragraphs and undoing restores both paragraphs and notes", async ({
    page,
  }) => {
    await openNotedScene(page);

    // From `door.` through `Ra`, so both notes lose text.
    await selectAcrossParagraphs(page, [0, 15], [1, 2]);
    await page.keyboard.press("ControlOrMeta+x");
    await expect.poll(() => texts(page)).toEqual([`Mara opens the ${SECOND.slice(2)}`, THIRD]);
    await settle(page);

    await undo(page);
    await expectOriginal(page);

    await reload(page, 3);
    await expectOriginal(page);
  });

  test.fixme("cutting from inside a highlight into the next paragraph keeps only the highlight's remaining text (#418)", async ({
    page,
  }) => {
    await openNotedScene(page);
    const cut = [`Mara opens ${SECOND.slice(10)}`, THIRD];

    // From after `Mara opens ` to after `Rain hamme`.
    await selectAcrossParagraphs(page, [0, 11], [1, 10]);
    await page.keyboard.press("ControlOrMeta+x");
    await expectState(page, cut, ["opens "]);
    expect(await marks(page, 0)).toEqual([highlight("opens ")]);

    await reload(page, 2);
    await expectState(page, cut, ["opens "]);
    expect(await marks(page, 0)).toEqual([highlight("opens ")]);
  });
});

test.describe("paste over noted text", () => {
  test("pasting plain text inside a highlight grows its quote", async ({ page }) => {
    await openNotedScene(page);
    const pasted = ["Mara opens big the door.", SECOND, THIRD];

    await select(page, 0, 11, 11);
    await pastePlain(page, "big ");
    await expectState(page, pasted, ["opens big the door", COMMENT]);
    expect(await marks(page, 0)).toEqual([highlight("opens big the door")]);

    await reload(page, 3);
    await expectState(page, pasted, ["opens big the door", COMMENT]);
    expect(await marks(page, 0)).toEqual([highlight("opens big the door")]);
  });

  test("pasting over the start of a highlight keeps the rest of its quote", async ({ page }) => {
    await openNotedScene(page);
    const pasted = ["MaXns the door.", SECOND, THIRD];

    // `ra ope`, which covers the start of the highlight.
    await select(page, 0, 2, 8);
    await pastePlain(page, "X");
    await expectState(page, pasted, ["ns the door", COMMENT]);
    expect(await marks(page, 0)).toEqual([highlight("ns the door")]);

    await reload(page, 3);
    await expectState(page, pasted, ["ns the door", COMMENT]);
    expect(await marks(page, 0)).toEqual([highlight("ns the door")]);
  });

  test("pasting over a whole comment removes it, and one Undo restores the text and note", async ({
    page,
  }) => {
    await openNotedScene(page);
    const pasted = [FIRST, "Snow hammers the window.", THIRD];

    await select(page, 1, 0, 4);
    await pastePlain(page, "Snow");
    await expectState(page, pasted, [HIGHLIGHT]);
    expect(await marks(page, 1)).toEqual([]);

    await reload(page, 3);
    await expectState(page, pasted, [HIGHLIGHT]);
    expect(await marks(page, 1)).toEqual([]);

    await editors(page).nth(1).click();
    await undo(page);
    await expectOriginal(page);

    await reload(page, 3);
    await expectOriginal(page);
  });

  test.fixme("pasting over a highlight's end keeps the pasted text out of it (#418)", async ({
    page,
  }) => {
    await openNotedScene(page);
    const pasted = ["Mara opens the window, slowly.", SECOND, THIRD];

    await select(page, 0, 15, 20);
    await pastePlain(page, "window, slowly.");
    await expectState(page, pasted, ["opens the ", COMMENT]);
    expect(await marks(page, 0)).toEqual([highlight("opens the ")]);

    await reload(page, 3);
    await expectState(page, pasted, ["opens the ", COMMENT]);
    expect(await marks(page, 0)).toEqual([highlight("opens the ")]);
  });

  test.fixme("pasting Write elements inside a highlight keeps the pasted text out of it (#418)", async ({
    page,
  }) => {
    await openNotedScene(page);
    const copied = ["Snow falls.", "Wind howls."];
    const html = copied.map((text) => `<div data-screenplay-type="action">${text}</div>`).join("");
    const expectNoPastedText = async () => {
      await expectNotesCount(page, 2);
      const all = (await quotes(page).allTextContents()).join("\n");
      for (const text of copied) {
        expect(all).not.toContain(text.slice(0, -1));
      }
    };

    // Mara opens |the door.
    await select(page, 0, 11, 11);
    await writeClipboard(page, { "text/html": html, "text/plain": copied.join("\n\n") });
    await page.keyboard.press("ControlOrMeta+v");
    await expect.poll(async () => (await texts(page)).length).toBe(4);
    await expect.poll(() => texts(page)).toContain(SECOND);
    await expectNoPastedText();

    await reload(page, 4);
    await expectNoPastedText();
  });
});

test.describe("typing over noted text", () => {
  test.fixme("typing over the end of a comment keeps the text it still covers (#418)", async ({
    page,
  }) => {
    await openNotedScene(page);
    const typed = [FIRST, "RaZ", THIRD];

    // `in hammers the window.`
    await select(page, 1, 2, SECOND.length);
    await page.keyboard.type("Z");
    await expectState(page, typed, [HIGHLIGHT, "Ra"]);
    expect(await marks(page, 1)).toEqual([comment("Ra")]);

    await reload(page, 3);
    await expectState(page, typed, [HIGHLIGHT, "Ra"]);
    expect(await marks(page, 1)).toEqual([comment("Ra")]);
  });
});
