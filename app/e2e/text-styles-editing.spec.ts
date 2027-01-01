import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  exportArchive,
  fdxDocument,
  importFdx,
  openFreshDraft,
  paragraphs,
  renderedParagraphs,
  selectAcrossParagraphs,
  selectAnnotatable,
  typeParagraphs,
} from "./helpers";
import {
  editFromPreview,
  openDraftWithHistory,
  previewVersion,
  savedCard,
  saveWithShortcut,
  titleInput,
  typeInParagraph,
} from "./history";

/** The text and computed bold, italic and underline of every styled span inside `root`. */
const renderedEmphasis = (root: Locator) =>
  root.evaluate((element) =>
    Array.from(element.querySelectorAll<HTMLElement>("[data-text-style]")).map((span) => {
      const style = getComputedStyle(span);
      return {
        text: span.textContent,
        bold: Number(style.fontWeight) >= 700,
        italic: style.fontStyle === "italic",
        underline: style.textDecorationLine.includes("underline"),
      };
    }),
  );

const emphasis = (text: string, { bold = false, italic = false, underline = false } = {}) => ({
  text,
  bold,
  italic,
  underline,
});

const editor = (page: Page, index: number) => page.locator(".paragraph-editor").nth(index);
const script = (page: Page) => page.locator(".paragraph-editor");
const styledSpans = (page: Page) => page.locator(".paragraph-editor [data-text-style]");
const modes = (page: Page) => page.getByRole("tablist", { name: "Mode" });

async function switchMode(page: Page, mode: "Write" | "Annotate") {
  await modes(page).getByRole("tab", { name: mode }).click();
}

/** Waits past the edit commit debounce, then reloads and waits for the editor. */
async function reload(page: Page) {
  await page.waitForTimeout(600);
  await page.reload();
  await expect(paragraphs(page).first()).toBeVisible();
}

async function importActions(page: Page, texts: string[]) {
  await importFdx(page, "Styles.fdx", fdxDocument(texts.map((text) => ({ type: "Action", text }))));
  await expect
    .poll(() => renderedParagraphs(page))
    .toEqual(texts.map((text) => ({ type: "action", text })));
}

test.describe("styling a fresh draft", () => {
  test.beforeEach(async ({ page }) => {
    await openFreshDraft(page);
  });

  test("a style applied within the commit debounce of typing survives a reload", async ({
    page,
  }) => {
    await editor(page, 0).click();
    await page.keyboard.type("Hello world");
    await selectAcrossParagraphs(page, [0, 6], [0, 11]);
    await page.keyboard.press("ControlOrMeta+b");
    await expect
      .poll(() => renderedEmphasis(editor(page, 0)))
      .toEqual([emphasis("world", { bold: true })]);

    await reload(page);
    await expect(editor(page, 0)).toHaveText("Hello world");
    await expect
      .poll(() => renderedEmphasis(editor(page, 0)))
      .toEqual([emphasis("world", { bold: true })]);
  });

  test("italicising text appended to an existing paragraph within the debounce survives a reload", async ({
    page,
  }) => {
    await importActions(page, ["Rain falls."]);
    await typeInParagraph(page, 0, " and more");
    await selectAcrossParagraphs(page, [0, 11], [0, 20]);
    await page.keyboard.press("ControlOrMeta+i");
    await expect
      .poll(() => renderedEmphasis(editor(page, 0)))
      .toEqual([emphasis(" and more", { italic: true })]);

    await reload(page);
    await expect(editor(page, 0)).toHaveText("Rain falls. and more");
    await expect
      .poll(() => renderedEmphasis(editor(page, 0)))
      .toEqual([emphasis(" and more", { italic: true })]);
  });

  test("undo removes a bold in one step, redo restores it, and the state survives a reload", async ({
    page,
  }) => {
    await importActions(page, ["She is not alone."]);
    await selectAcrossParagraphs(page, [0, 7], [0, 10]);
    await page.keyboard.press("ControlOrMeta+b");
    const bold = [emphasis("not", { bold: true })];
    await expect.poll(() => renderedEmphasis(editor(page, 0))).toEqual(bold);

    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => renderedEmphasis(editor(page, 0))).toEqual([]);
    await expect(editor(page, 0)).toHaveText("She is not alone.");
    await page.keyboard.press("Shift+ControlOrMeta+z");
    await expect.poll(() => renderedEmphasis(editor(page, 0))).toEqual(bold);

    await reload(page);
    await expect(editor(page, 0)).toHaveText("She is not alone.");
    await expect.poll(() => renderedEmphasis(editor(page, 0))).toEqual(bold);
  });

  test("Cmd/Ctrl+A then Cmd/Ctrl+B bolds every paragraph, and again removes it", async ({
    page,
  }) => {
    const texts = ["INT. ROOM - DAY", "Mara walks in.", "She sits."];
    await typeParagraphs(page, texts);
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("ControlOrMeta+b");
    for (const [index, text] of texts.entries()) {
      await expect
        .poll(() => renderedEmphasis(editor(page, index)))
        .toEqual([emphasis(text, { bold: true })]);
    }

    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("ControlOrMeta+b");
    await expect(styledSpans(page)).toHaveCount(0);
    await expect(script(page)).toHaveText(texts);
  });

  test("Cmd/Ctrl+B at a collapsed caret, then typing, inserts plain text", async ({ page }) => {
    await importActions(page, ["Rain falls."]);
    await selectAcrossParagraphs(page, [0, 4], [0, 4]);
    await page.keyboard.press("ControlOrMeta+b");
    await page.keyboard.type(" hard");
    await expect(editor(page, 0)).toHaveText("Rain hard falls.");
    await expect(styledSpans(page)).toHaveCount(0);

    await reload(page);
    await expect(editor(page, 0)).toHaveText("Rain hard falls.");
    await expect(styledSpans(page)).toHaveCount(0);
  });

  test('document.execCommand("bold") changes and saves nothing', async ({ page }) => {
    await importActions(page, ["Rain falls."]);
    await selectAcrossParagraphs(page, [0, 0], [0, 4]);
    await page.evaluate(() => document.execCommand("bold"));
    // The browser may wrap the DOM text in <b>, but the script's styles stay unchanged.
    await expect(styledSpans(page)).toHaveCount(0);
    await expect(editor(page, 0)).toHaveText("Rain falls.");

    await reload(page);
    await expect(editor(page, 0)).toHaveText("Rain falls.");
    await expect(styledSpans(page)).toHaveCount(0);
    await expect(page.locator(".paragraph-editor :is(b, strong)")).toHaveCount(0);
  });

  test("Cmd/Ctrl+U in the title field and Cmd/Ctrl+B in Annotate mode leave the script unstyled", async ({
    page,
  }) => {
    await importActions(page, ["Rain falls."]);
    await titleInput(page).fill("Storm");
    await titleInput(page).selectText();
    await page.keyboard.press("ControlOrMeta+u");
    await expect(titleInput(page)).toHaveValue("Storm");
    await expect(styledSpans(page)).toHaveCount(0);

    await switchMode(page, "Annotate");
    // Select without the mouseup that would open the note dialog.
    await page
      .locator(".annotation-selectable")
      .first()
      .evaluate((root) => {
        const range = document.createRange();
        range.setStart(root.firstChild as Node, 0);
        range.setEnd(root.firstChild as Node, 4);
        const selection = window.getSelection() as Selection;
        selection.removeAllRanges();
        selection.addRange(range);
      });
    await page.keyboard.press("ControlOrMeta+b");
    await expect(page.locator(".annotation-selectable [data-text-style]")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await switchMode(page, "Write");
    await expect(styledSpans(page)).toHaveCount(0);
    await expect(editor(page, 0)).toHaveText("Rain falls.");
  });

  test("changing the element type keeps the underline of a styled range", async ({ page }) => {
    await importActions(page, ["mara", "Rain falls."]);
    await selectAcrossParagraphs(page, [0, 0], [0, 4]);
    await page.keyboard.press("ControlOrMeta+u");
    await expect
      .poll(() => renderedEmphasis(editor(page, 0)))
      .toEqual([emphasis("mara", { underline: true })]);

    await paragraphs(page).nth(0).locator("select.element-type-select").selectOption("character");
    await expect.poll(async () => (await renderedParagraphs(page))[0].type).toBe("character");
    await expect
      .poll(() => renderedEmphasis(editor(page, 0)))
      .toEqual([emphasis("mara", { underline: true })]);

    await reload(page);
    await expect.poll(async () => (await renderedParagraphs(page))[0].type).toBe("character");
    await expect
      .poll(() => renderedEmphasis(editor(page, 0)))
      .toEqual([emphasis("mara", { underline: true })]);
  });

  test("a note after bold text lines its backdrop mark up with the text in Annotate and Write mode", async ({
    page,
  }) => {
    const text = "Mara opens the door and stands in the rain.";
    await importActions(page, [text]);
    await selectAcrossParagraphs(page, [0, 0], [0, 10]);
    await page.keyboard.press("ControlOrMeta+b");
    await expect
      .poll(() => renderedEmphasis(editor(page, 0)))
      .toEqual([emphasis("Mara opens", { bold: true })]);

    const start = text.indexOf("stands");
    const end = start + "stands".length;
    await switchMode(page, "Annotate");
    await selectAnnotatable(page, { paragraph: 0, offset: start }, { paragraph: 0, offset: end });
    const dialog = page.getByRole("dialog");
    await dialog.getByPlaceholder("Add context for collaborators…").fill("Slower");
    await dialog.getByRole("button", { name: "Sign and add" }).click();
    await expect(dialog).toBeHidden();

    const mark = page.locator('.annotation-backdrop span[class^="annotation-"]');
    await expect(mark).toHaveText("stands");
    await expect
      .poll(() => markOffsets(page, ".annotation-selectable", start, end))
      .toEqual({ dx: 0, dy: 0, dw: 0 });

    await switchMode(page, "Write");
    await expect(mark).toHaveText("stands");
    await expect
      .poll(() => markOffsets(page, ".paragraph-editor", start, end))
      .toEqual({ dx: 0, dy: 0, dw: 0 });
  });
});

/**
 * How far the first paragraph's backdrop mark is from the text `[start, end)` drawn in `target`,
 * rounded to whole pixels.
 */
const markOffsets = (page: Page, target: string, start: number, end: number) =>
  page.evaluate(
    ({ selector, from, to }) => {
      const paragraph = document.querySelector(".paragraph[data-paragraph-id]") as Element;
      const mark = paragraph.querySelector('.annotation-backdrop span[class^="annotation-"]');
      const root = paragraph.querySelector(selector);
      if (!mark || !root) return null;
      const range = document.createRange();
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let offset = 0;
      for (
        let node = walker.nextNode() as Text | null;
        node;
        node = walker.nextNode() as Text | null
      ) {
        const next = offset + node.length;
        if (from >= offset && from < next) range.setStart(node, from - offset);
        if (to > offset && to <= next) {
          range.setEnd(node, to - offset);
          break;
        }
        offset = next;
      }
      const text = range.getBoundingClientRect();
      const marked = mark.getBoundingClientRect();
      return {
        dx: Math.round(marked.left - text.left) || 0,
        dy: Math.round(marked.top - text.top) || 0,
        dw: Math.round(marked.width - text.width) || 0,
      };
    },
    { selector: target, from: start, to: end },
  );

test.describe("styles in versions", () => {
  test.beforeEach(async ({ page }) => {
    await openDraftWithHistory(page);
  });

  test("Edit from here on a version with bold restores the bold, which survives a reload", async ({
    page,
  }) => {
    await typeInParagraph(page, 0, "Rain falls hard.");
    await selectAcrossParagraphs(page, [0, 0], [0, 4]);
    await page.keyboard.press("ControlOrMeta+b");
    const bold = [emphasis("Rain", { bold: true })];
    await expect.poll(() => renderedEmphasis(editor(page, 0))).toEqual(bold);
    await saveWithShortcut(page, "v0");

    await selectAcrossParagraphs(page, [0, 0], [0, 4]);
    await page.keyboard.press("ControlOrMeta+b");
    await expect(styledSpans(page)).toHaveCount(0);
    await saveWithShortcut(page, "v1");

    await editFromPreview(page, "v0");
    await expect(editor(page, 0)).toHaveText("Rain falls hard.");
    await expect.poll(() => renderedEmphasis(editor(page, 0))).toEqual(bold);

    await page.clock.runFor(1000);
    await page.reload();
    await expect(paragraphs(page).first()).toBeVisible();
    await expect(editor(page, 0)).toHaveText("Rain falls hard.");
    await expect.poll(() => renderedEmphasis(editor(page, 0))).toEqual(bold);
  });

  test.fixme("a style toggle is signed and counted in the next version (#493)", async ({
    page,
  }) => {
    await typeInParagraph(page, 0, "Rain falls hard.");
    await saveWithShortcut(page, "v0");
    const before = (await exportArchive(page)).archive.operations.length;

    await selectAcrossParagraphs(page, [0, 0], [0, 4]);
    await page.keyboard.press("ControlOrMeta+b");
    await expect(styledSpans(page)).toHaveCount(1);
    await expect
      .poll(async () => (await exportArchive(page)).archive.operations.length)
      .toBe(before + 1);

    await saveWithShortcut(page, "v1");
    await expect(savedCard(page, "v1")).toContainText(/\b1 signed changes/);
  });

  test.fixme("previewing a version with bold renders it bold and marks the style-only difference (#494)", async ({
    page,
  }) => {
    await typeInParagraph(page, 0, "Rain falls hard.");
    await selectAcrossParagraphs(page, [0, 0], [0, 4]);
    await page.keyboard.press("ControlOrMeta+b");
    await expect(styledSpans(page)).toHaveCount(1);
    await saveWithShortcut(page, "v0");
    await selectAcrossParagraphs(page, [0, 0], [0, 4]);
    await page.keyboard.press("ControlOrMeta+b");
    await expect(styledSpans(page)).toHaveCount(0);
    await saveWithShortcut(page, "v1");

    await previewVersion(page, "v0");
    const diff = page.locator(".version-diff").first();
    await expect.poll(() => renderedEmphasis(diff)).toEqual([emphasis("Rain", { bold: true })]);
    // The text is unchanged, so something other than a plain "same" segment marks the change.
    await expect(
      page.locator(
        '.paragraph:has(.version-diff) [class*="version-diff__"]:not(.version-diff__same)',
      ),
    ).not.toHaveCount(0);
  });
});
