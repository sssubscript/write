import { expect, type Page, test } from "@playwright/test";
import {
  expectParagraphsSaved,
  fdxDocument,
  importFdx,
  moveCaretInParagraph,
  openFreshDraft,
} from "./helpers";

// Fifty short Action paragraphs fill page 1 with Action 1–26 and page 2 with Action 27–50.
const actions = Array.from({ length: 50 }, (_, index) => `Action ${index + 1}`);
const pageOneLast = "Action 26";
const pageTwoFirst = "Action 27";

const editorFor = (page: Page, text: string) =>
  page.locator(".paragraph-editor").filter({ hasText: new RegExp(`^${text}$`) });

const placeCaret = async (page: Page, text: string, edge: "start" | "end") => {
  await editorFor(page, text).click();
  await moveCaretInParagraph(page, edge);
};

test.beforeEach(async ({ page }) => {
  await openFreshDraft(page);
  await importFdx(
    page,
    "pages.fdx",
    fdxDocument(actions.map((text) => ({ type: "Action", text }))),
  );
  await expect(page.locator(".screenplay-page")).toHaveCount(2);
  await expect(
    page.getByLabel("Editable screenplay page 1").locator(".paragraph-editor").last(),
  ).toHaveText(pageOneLast);
  await expect(
    page.getByLabel("Editable screenplay page 2").locator(".paragraph-editor").first(),
  ).toHaveText(pageTwoFirst);
});

// pagination.spec.ts covers plain arrow keys across the break; these cover edits and selections.
test("typing after crossing a page break edits the paragraph on the new page", async ({ page }) => {
  await placeCaret(page, pageOneLast, "end");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.type("X");

  const expected = actions.map((text) => ({
    type: "action",
    text: text === pageTwoFirst ? `X${text}` : text,
  }));
  await page.getByLabel("Screenplay title").focus();
  await expectParagraphsSaved(page, expected);
});

/** The paragraph text and text offset of the selection's anchor and focus. */
const selectionEnds = (page: Page) =>
  page.evaluate(() => {
    const selection = window.getSelection()!;
    const end = (node: Node | null, offset: number) => {
      const element = node instanceof Element ? node : node?.parentElement;
      const editor = element?.closest(".paragraph-editor");
      if (!editor || !node) return null;
      const before = document.createRange();
      before.selectNodeContents(editor);
      before.setEnd(node, offset);
      return [editor.textContent, before.toString().length];
    };
    return {
      anchor: end(selection.anchorNode, selection.anchorOffset),
      focus: end(selection.focusNode, selection.focusOffset),
    };
  });

const selectedText = (page: Page) =>
  page.evaluate(() => window.getSelection()?.toString().replace(/\n+$/, ""));

test("Shift+ArrowDown extends the selection across a page break", async ({ page }) => {
  await placeCaret(page, pageOneLast, "start");
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Shift+ArrowDown");

  expect(await selectedText(page)).toBe(`${pageOneLast}\n${pageTwoFirst}`);
});

test("Shift+ArrowRight and Shift+ArrowLeft extend the selection across a page break", async ({
  page,
}) => {
  await placeCaret(page, pageOneLast, "end");
  for (const _ of "-A") await page.keyboard.press("Shift+ArrowRight");
  expect(await selectionEnds(page)).toEqual({
    anchor: [pageOneLast, pageOneLast.length],
    focus: [pageTwoFirst, 1],
  });

  await placeCaret(page, pageTwoFirst, "start");
  for (const _ of "-26") await page.keyboard.press("Shift+ArrowLeft");
  expect(await selectionEnds(page)).toEqual({
    anchor: [pageTwoFirst, 0],
    focus: [pageOneLast, pageOneLast.length - 2],
  });
});
