import { expect, type Page, test } from "@playwright/test";
import {
  expectParagraphsSaved,
  exportFdx,
  importFdx,
  moveCaretInParagraph,
  openFreshDraft,
  paragraphs,
  readClipboard,
  renderedParagraphs,
  selectAcrossParagraphs,
  selectAnnotatable,
  typeParagraphs,
  writeClipboard,
} from "./helpers";

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

type Paragraph = { type: string; text: string };

const HEADING: Paragraph = { type: "scene-heading", text: "INT. HOUSE" };

const texts = async (page: Page) => (await renderedParagraphs(page)).map(({ text }) => text);

/** Returns the index among all paragraphs of the one holding the caret, or -1. */
const caretParagraph = (page: Page) =>
  page.evaluate(() => {
    const anchor = window.getSelection()?.anchorNode;
    const element = anchor instanceof Element ? anchor : anchor?.parentElement;
    const paragraph = element?.closest(".paragraph[data-paragraph-id]");
    return Array.from(document.querySelectorAll(".paragraph[data-paragraph-id]")).indexOf(
      paragraph as Element,
    );
  });

/** Returns the caret's text offset within its `.paragraph-editor`, or -1 outside one. */
const caretOffset = (page: Page) =>
  page.evaluate(() => {
    const selection = window.getSelection();
    const anchor = selection?.anchorNode;
    const element = anchor instanceof Element ? anchor : anchor?.parentElement;
    const editor = element?.closest(".paragraph-editor");
    if (!selection || !anchor || !editor) return -1;
    const range = document.createRange();
    range.setStart(editor, 0);
    range.setEnd(anchor, selection.anchorOffset);
    return range.toString().length;
  });

/** Checks the caret is in paragraph `index` at text offset `offset`. */
async function expectCaret(page: Page, index: number, offset: number) {
  await expect.poll(() => caretParagraph(page)).toBe(index);
  await expect.poll(() => caretOffset(page)).toBe(offset);
}

/** Collapses the selection to `offset` within paragraph `index`. */
const placeCaretAt = (page: Page, index: number, offset: number) =>
  selectAcrossParagraphs(page, [index, offset], [index, offset]);

/** Sets paragraph `index`'s element type with its element-type select. */
const setType = (page: Page, index: number, type: string) =>
  paragraphs(page)
    .nth(index)
    .locator("select.element-type-select")
    .selectOption(type, { force: true });

/** Types the Scene heading, then an Action built from `lines` joined with Shift+Enter. */
async function typeMultiLineAction(page: Page, lines: string[]) {
  await typeParagraphs(page, [HEADING.text, ""]);
  for (const [index, line] of lines.entries()) {
    if (index > 0) await page.keyboard.press("Shift+Enter");
    await page.keyboard.type(line);
  }
  await expect.poll(() => texts(page)).toEqual([HEADING.text, lines.join("\n")]);
}

async function switchMode(page: Page, mode: "Write" | "Annotate") {
  await page.getByRole("tablist", { name: "Mode" }).getByRole("tab", { name: mode }).click();
}

test.beforeEach(async ({ page }) => {
  await openFreshDraft(page);
});

test.describe("typing around a line break", () => {
  test("Shift+Enter at the end puts the caret on the new line and Backspace undoes it", async ({
    page,
  }) => {
    await typeMultiLineAction(page, ["abc"]);
    await page.keyboard.press("Shift+Enter");
    await expectCaret(page, 1, 4);
    await page.keyboard.type("x");
    await expect.poll(() => texts(page)).toEqual([HEADING.text, "abc\nx"]);
    await expectCaret(page, 1, 5);

    await page.keyboard.press("Backspace");
    await expect.poll(() => texts(page)).toEqual([HEADING.text, "abc\n"]);
    await page.keyboard.press("Backspace");
    await expectCaret(page, 1, 3);

    await expectParagraphsSaved(page, [HEADING, { type: "action", text: "abc" }]);
  });

  test("two Shift+Enters, typing, and two Backspaces leave one line break", async ({ page }) => {
    await typeMultiLineAction(page, ["abc"]);
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type("x");
    await expect.poll(() => texts(page)).toEqual([HEADING.text, "abc\n\nx"]);

    await page.keyboard.press("Backspace");
    await page.keyboard.press("Backspace");
    await expect.poll(() => texts(page)).toEqual([HEADING.text, "abc\n"]);
    await expectCaret(page, 1, 4);
    await page.keyboard.type("y");

    await expectParagraphsSaved(page, [HEADING, { type: "action", text: "abc\ny" }]);
  });

  test("Backspace empties an element holding only a line break, then removes it", async ({
    page,
  }) => {
    await typeParagraphs(page, [HEADING.text, "abc", ""]);
    await page.keyboard.press("Shift+Enter");
    await expect.poll(() => texts(page)).toEqual([HEADING.text, "abc", "\n"]);
    await expectCaret(page, 2, 1);

    await page.keyboard.press("Backspace");
    await expect.poll(() => texts(page)).toEqual([HEADING.text, "abc", ""]);
    await expectCaret(page, 2, 0);

    await page.keyboard.press("Backspace");
    await expect.poll(() => texts(page)).toEqual([HEADING.text, "abc"]);
    await expectCaret(page, 1, 3);

    await page.keyboard.press("Backspace");
    await expectParagraphsSaved(page, [HEADING, { type: "action", text: "ab" }]);
  });

  test("Backspace and Delete join the lines and Shift+Enter splits them again", async ({
    page,
  }) => {
    await typeMultiLineAction(page, ["Alpha", "Beta"]);
    await placeCaretAt(page, 1, "Alpha\n".length);

    await page.keyboard.press("Backspace");
    await expect.poll(() => texts(page)).toEqual([HEADING.text, "AlphaBeta"]);
    await expectCaret(page, 1, 5);

    await page.keyboard.press("Shift+Enter");
    await expect.poll(() => texts(page)).toEqual([HEADING.text, "Alpha\nBeta"]);
    await expectCaret(page, 1, 6);

    await page.keyboard.press("ArrowLeft");
    await expectCaret(page, 1, 5);
    await page.keyboard.press("Delete");
    await expect.poll(() => texts(page)).toEqual([HEADING.text, "AlphaBeta"]);
    await expectCaret(page, 1, 5);

    await expectParagraphsSaved(page, [HEADING, { type: "action", text: "AlphaBeta" }]);
  });

  test("ArrowUp and ArrowDown walk line by line through the element and out of it", async ({
    page,
  }) => {
    await typeMultiLineAction(page, ["one", "two", "three"]);
    await page.keyboard.press("Enter");
    await page.keyboard.type("After");
    await expect.poll(() => texts(page)).toEqual([HEADING.text, "one\ntwo\nthree", "After"]);

    // Start of each line: "one" at 0, "two" at 4, "three" at 8.
    await placeCaretAt(page, 1, 8);
    await page.keyboard.press("ArrowUp");
    await expectCaret(page, 1, 4);
    await page.keyboard.press("ArrowUp");
    await expectCaret(page, 1, 0);
    await page.keyboard.press("ArrowUp");
    await expect.poll(() => caretParagraph(page)).toBe(0);

    await page.keyboard.press("ArrowDown");
    await expect.poll(() => caretParagraph(page)).toBe(1);
    await placeCaretAt(page, 1, 0);
    await page.keyboard.press("ArrowDown");
    await expectCaret(page, 1, 4);
    await page.keyboard.press("ArrowDown");
    await expectCaret(page, 1, 8);
    await page.keyboard.press("ArrowDown");
    await expect.poll(() => caretParagraph(page)).toBe(2);

    await page.keyboard.press("ArrowUp");
    await expect.poll(() => caretParagraph(page)).toBe(1);
    await placeCaretAt(page, 1, 8);
    await page.keyboard.press("ArrowUp");
    await page.keyboard.type("X");

    await expectParagraphsSaved(page, [
      HEADING,
      { type: "action", text: "one\nXtwo\nthree" },
      { type: "action", text: "After" },
    ]);
  });

  test("Enter over a selection at the end of an element inserts a line break", async ({ page }) => {
    // Pins current behavior: Enter with a selection replaces it with a line break even at the end,
    // and only the next Enter starts a new element.
    await typeParagraphs(page, [HEADING.text, "Hello world"]);
    await selectAcrossParagraphs(page, [1, "Hello wor".length], [1, "Hello world".length]);

    await page.keyboard.press("Enter");
    await expect.poll(() => texts(page)).toEqual([HEADING.text, "Hello wor\n"]);

    await page.keyboard.press("Enter");
    await expect.poll(() => renderedParagraphs(page)).toHaveLength(3);
    await page.keyboard.type("Next");

    await expectParagraphsSaved(page, [
      HEADING,
      { type: "action", text: "Hello wor\n" },
      { type: "action", text: "Next" },
    ]);
  });

  test("Undo removes the typed character and the line break as separate steps", async ({
    page,
  }) => {
    await typeMultiLineAction(page, ["abc"]);
    await page.waitForTimeout(600);
    await page.keyboard.press("Shift+Enter");
    await page.waitForTimeout(600);
    await page.keyboard.type("d");
    await expect.poll(() => texts(page)).toEqual([HEADING.text, "abc\nd"]);
    await page.waitForTimeout(600);

    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => texts(page)).toEqual([HEADING.text, "abc\n"]);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => texts(page)).toEqual([HEADING.text, "abc"]);

    await page.getByLabel("Screenplay title").focus();
    await expectParagraphsSaved(page, [HEADING, { type: "action", text: "abc" }]);
  });
});

test.describe("line breaks in other features", () => {
  test("an Action with a line break exports one FDX Text and imports back unchanged", async ({
    page,
  }) => {
    await typeMultiLineAction(page, ["Mara", "walks"]);
    await page.getByLabel("Screenplay title").focus();

    const { xml } = await exportFdx(page);
    const exported = await page.evaluate((source) => {
      const document = new DOMParser().parseFromString(source, "application/xml");
      return Array.from(document.querySelectorAll("FinalDraft > Content > Paragraph")).map(
        (element) => ({
          type: element.getAttribute("Type"),
          texts: Array.from(element.querySelectorAll(":scope > Text")).map((t) => t.textContent),
        }),
      );
    }, xml);
    expect(exported).toEqual([
      { type: "Scene Heading", texts: [HEADING.text] },
      { type: "Action", texts: ["Mara\nwalks"] },
    ]);

    await openFreshDraft(page);
    await importFdx(page, "Round trip.fdx", xml);
    await expectParagraphsSaved(page, [HEADING, { type: "action", text: "Mara\nwalks" }]);
  });

  test("a Comment across a line break is created and the paragraph stays editable", async ({
    page,
  }) => {
    await typeMultiLineAction(page, ["line", "second"]);
    await page.getByLabel("Screenplay title").focus();
    await page.waitForTimeout(600);

    await switchMode(page, "Annotate");
    await page.getByRole("button", { name: "Comment", exact: true }).click();
    await selectAnnotatable(
      page,
      { paragraph: 1, offset: 0 },
      { paragraph: 1, offset: "line\nsecond".length },
    );
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    // The dialog and the card show the quoted line break as a space.
    await expect(dialog).toHaveAccessibleDescription("“line second”");
    expect(await dialog.evaluate((element) => (element as HTMLElement).innerText)).toContain(
      "“line second”",
    );
    await dialog.getByPlaceholder("Add context for collaborators…").fill("Across the break");
    await dialog.getByRole("button", { name: "Sign and add" }).click();
    await expect(dialog).toBeHidden();

    const card = page.locator(".note-card");
    await expect(card).toHaveCount(1);
    await expect(card.locator("small")).toHaveText("comment · signed");
    await expect(card.locator("blockquote")).toHaveText("line second");
    expect(
      await card.locator("blockquote").evaluate((element) => (element as HTMLElement).innerText),
    ).toBe("line second");

    await switchMode(page, "Write");
    await paragraphs(page).nth(1).locator(".paragraph-editor").click();
    await moveCaretInParagraph(page, "end");
    await page.keyboard.type(" end");
    await page.getByLabel("Screenplay title").focus();

    await expectParagraphsSaved(page, [HEADING, { type: "action", text: "line\nsecond end" }]);
    await expect(page.locator(".note-card")).toHaveCount(1);
  });

  test("copying and pasting multi-line Character and Dialogue keeps breaks and types", async ({
    page,
  }) => {
    await typeParagraphs(page, ["mara", ""]);
    await paragraphs(page).nth(0).locator(".paragraph-editor").click();
    await moveCaretInParagraph(page, "end");
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type("(v.o.)");
    await paragraphs(page).nth(1).locator(".paragraph-editor").click();
    await page.keyboard.type("Line one");
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type("line two");
    await setType(page, 0, "character");
    await setType(page, 1, "dialogue");
    const script = [
      { type: "character", text: "mara\n(v.o.)" },
      { type: "dialogue", text: "Line one\nline two" },
    ];
    await expect.poll(() => renderedParagraphs(page)).toEqual(script);

    await selectAcrossParagraphs(page, [0, 0], [1, script[1].text.length]);
    await writeClipboard(page, { "text/plain": "" });
    await page.keyboard.press("ControlOrMeta+c");
    expect((await readClipboard(page)).html).toContain("data-screenplay-type");

    await placeCaretAt(page, 1, script[1].text.length);
    await page.keyboard.press("Enter");
    await expect.poll(() => renderedParagraphs(page)).toHaveLength(3);
    await page.keyboard.press("ControlOrMeta+v");

    await expectParagraphsSaved(page, [...script, ...script]);
  });

  test("plain-text copy indents every line of a multi-line element (#341)", async ({ page }) => {
    await typeParagraphs(page, ["int. house", "mara", "Line one"]);
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type("line two");
    await paragraphs(page).nth(1).locator(".paragraph-editor").click();
    await moveCaretInParagraph(page, "end");
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type("(v.o.)");
    await setType(page, 1, "character");
    await setType(page, 2, "dialogue");
    await expect
      .poll(() => renderedParagraphs(page))
      .toEqual([
        { type: "scene-heading", text: "int. house" },
        { type: "character", text: "mara\n(v.o.)" },
        { type: "dialogue", text: "Line one\nline two" },
      ]);

    await paragraphs(page).nth(0).locator(".paragraph-editor").click();
    await page.keyboard.press("ControlOrMeta+a");
    await writeClipboard(page, { "text/plain": "" });
    await page.keyboard.press("ControlOrMeta+c");

    expect((await readClipboard(page)).text).toBe(
      [
        "INT. HOUSE",
        "",
        `${" ".repeat(20)}MARA`,
        `${" ".repeat(20)}(V.O.)`,
        "",
        `${" ".repeat(10)}Line one`,
        `${" ".repeat(10)}line two`,
      ].join("\n"),
    );
  });

  test("a Scene heading with a line break shows on one line in the Scenes list", async ({
    page,
  }) => {
    await page.locator(".paragraph-editor").first().click();
    await page.keyboard.type("INT. HOUSE");
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type("NIGHT");
    await page.getByLabel("Screenplay title").focus();
    await expect.poll(() => texts(page)).toEqual(["INT. HOUSE\nNIGHT"]);

    await page.getByRole("tab", { name: /Scenes/ }).click();
    const scenes = page.getByRole("navigation", { name: "Scenes" }).getByRole("button");
    await expect(scenes).toHaveCount(1);
    await expect(scenes.first()).toContainText("INT. HOUSE NIGHT");
  });
});
