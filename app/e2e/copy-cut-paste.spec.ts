import { expect, type Page, test } from "@playwright/test";
import {
  expectParagraphsSaved,
  fdxDocument,
  importFdx,
  moveCaretInParagraph,
  openFreshDraft,
  paragraphs,
  readClipboard,
  renderedParagraphs,
  selectAcrossParagraphs,
  writeClipboard,
} from "./helpers";

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

type Paragraph = { type: string; text: string };

const finalDraftTypes: Record<string, string> = {
  "scene-heading": "Scene Heading",
  action: "Action",
  character: "Character",
  dialogue: "Dialogue",
  parenthetical: "Parenthetical",
  transition: "Transition",
  shot: "Shot",
  general: "General",
};

/** One paragraph of each element type, in the element-type menu's order. */
const everyType: Paragraph[] = [
  { type: "scene-heading", text: "INT. HOUSE - DAY" },
  { type: "action", text: "Mara walks in." },
  { type: "character", text: "MARA" },
  { type: "dialogue", text: "Hello there." },
  { type: "parenthetical", text: "(quietly)" },
  { type: "transition", text: "CUT TO:" },
  { type: "shot", text: "CLOSE ON MARA" },
  { type: "general", text: "A note." },
];

/** Leading spaces Copy's plain text gives each element type on a typed screenplay page. */
const plainIndent: Record<string, number> = {
  "scene-heading": 0,
  action: 0,
  character: 20,
  dialogue: 10,
  parenthetical: 15,
  shot: 0,
  general: 0,
};

const actions = (count: number) =>
  Array.from({ length: count }, (_, index) => ({ type: "action", text: `Action ${index + 1}` }));

const editors = (page: Page) => page.locator(".paragraph-editor");
const pages = (page: Page) => page.locator("section.screenplay-page[data-page-number]");

/** Imports `content` as a Final Draft file and waits until it has replaced the draft. */
async function importScript(page: Page, content: Paragraph[]) {
  await importFdx(
    page,
    "Clipboard.fdx",
    fdxDocument(content.map(({ type, text }) => ({ type: finalDraftTypes[type], text }))),
  );
  await expect.poll(() => renderedParagraphs(page)).toEqual(content);
}

/** Copies the current selection with Cmd/Ctrl+C and returns what the clipboard holds. */
async function copySelection(page: Page) {
  await writeClipboard(page, { "text/plain": "" });
  await page.keyboard.press("ControlOrMeta+c");
  return readClipboard(page);
}

/** The `data-screenplay-type`, text, and inline style of each block in Write's copied HTML. */
const htmlBlocks = (page: Page, html: string) =>
  page.evaluate((source) => {
    const container = document.createElement("div");
    container.innerHTML = source;
    return Array.from(container.querySelectorAll("div")).map((element) => ({
      type: element.getAttribute("data-screenplay-type") || "",
      text: element.textContent || "",
      style: element.getAttribute("style") || "",
    }));
  }, html);

/** The element types and texts in Write's copied HTML. */
async function copiedParagraphs(page: Page, html: string) {
  return (await htmlBlocks(page, html)).map(({ type, text }) => ({ type, text }));
}

/** Collapses the selection to `offset` within paragraph `index`. */
const placeCaretAt = (page: Page, index: number, offset: number) =>
  selectAcrossParagraphs(page, [index, offset], [index, offset]);

/** Write's own clipboard HTML for `items`, as its Copy produces it. */
const writeHtml = (items: Paragraph[]) =>
  items.map(({ type, text }) => `<div data-screenplay-type="${type}">${text}</div>`).join("");

test.beforeEach(async ({ page }) => {
  await openFreshDraft(page);
});

test.describe("Copy", () => {
  test("copies Scene heading, Character, and Transition in upper case as shown (#328)", async ({
    page,
  }) => {
    await importScript(page, [
      { type: "scene-heading", text: "int. house - day" },
      { type: "character", text: "mara" },
      { type: "transition", text: "cut to:" },
    ]);
    await expect(editors(page).nth(1)).toHaveCSS("text-transform", "uppercase");

    await selectAcrossParagraphs(page, [0, 0], [2, "cut to:".length]);
    const clipboard = await copySelection(page);

    const lines = clipboard.text.split("\n\n");
    expect(lines.map((line) => line.trimStart())).toEqual(["INT. HOUSE - DAY", "MARA", "CUT TO:"]);
    expect(lines[1]).toBe(`${" ".repeat(20)}MARA`);
    // A typed page right-aligns transitions, so the plain text indents them.
    expect(lines[2]).toMatch(/^ +CUT TO:$/);
    expect((await htmlBlocks(page, clipboard.html)).map(({ text }) => text)).toEqual([
      "INT. HOUSE - DAY",
      "MARA",
      "CUT TO:",
    ]);
  });

  test("copies all eight element types with their types and indentation", async ({ page }) => {
    await importScript(page, everyType);

    await selectAcrossParagraphs(page, [0, 0], [7, "A note.".length]);
    const clipboard = await copySelection(page);

    const blocks = await htmlBlocks(page, clipboard.html);
    expect(blocks.map(({ type, text }) => ({ type, text }))).toEqual(everyType);
    const style = Object.fromEntries(blocks.map(({ type, style }) => [type, style]));
    expect(style.character).toContain("margin-left:205px");
    expect(style.dialogue).toContain("margin-left:100px");
    expect(style.parenthetical).toContain("margin-left:150px");
    expect(style.transition).toContain("text-align:right");
    expect(style["scene-heading"]).toContain("text-transform:uppercase");

    const lines = clipboard.text.split("\n\n");
    expect(lines.map((line) => line.trimStart())).toEqual(everyType.map(({ text }) => text));
    for (const [index, { type, text }] of everyType.entries()) {
      if (type === "transition") continue;
      expect(lines[index], type).toBe(`${" ".repeat(plainIndent[type])}${text}`);
    }
  });

  test("Cmd/Ctrl+A then Copy copies every element and nothing more", async ({ page }) => {
    const script = everyType.slice(0, 4);
    await importScript(page, script);

    await editors(page).nth(1).click();
    await page.keyboard.press("ControlOrMeta+a");
    const clipboard = await copySelection(page);

    expect(await copiedParagraphs(page, clipboard.html)).toEqual(script);
    expect(clipboard.text.split("\n\n").map((line) => line.trim())).toEqual(
      script.map(({ text }) => text),
    );
  });

  test("triple-click then Copy copies just that paragraph", async ({ page }) => {
    await importScript(page, everyType.slice(0, 3));

    await editors(page).nth(1).click({ clickCount: 3 });
    const clipboard = await copySelection(page);

    expect(await copiedParagraphs(page, clipboard.html)).toEqual([everyType[1]]);
    expect(clipboard.text).toBe(everyType[1].text);
  });

  test("Copy right after typing includes the text just typed", async ({ page }) => {
    await editors(page).first().click();
    await page.keyboard.type("INT. HOUSE");
    // Copy within the edit commit debounce, before the typing is committed.
    await page.keyboard.press("ControlOrMeta+a");
    const clipboard = await copySelection(page);

    expect(await copiedParagraphs(page, clipboard.html)).toEqual([
      { type: "scene-heading", text: "INT. HOUSE" },
    ]);
    expect(clipboard.text).toBe("INT. HOUSE");
  });

  test("HTML special characters, tabs, and runs of spaces survive copy and paste", async ({
    page,
  }) => {
    const text = `<b>Tom & "Jerry"</b>\tthen   'three' spaces &amp; more`;
    await editors(page).first().click();
    await writeClipboard(page, { "text/plain": text });
    await page.keyboard.press("ControlOrMeta+v");
    await expect.poll(() => renderedParagraphs(page)).toEqual([{ type: "scene-heading", text }]);

    await page.keyboard.press("ControlOrMeta+a");
    const clipboard = await copySelection(page);
    // A Scene heading copies in upper case, as the page shows it; pasting back keeps the typed text.
    expect(clipboard.text).toBe(text.toUpperCase());
    expect(await copiedParagraphs(page, clipboard.html)).toEqual([
      { type: "scene-heading", text: text.toUpperCase() },
    ]);

    await moveCaretInParagraph(page, "end");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await renderedParagraphs(page)).length).toBe(2);
    await page.keyboard.press("ControlOrMeta+v");

    await expectParagraphsSaved(page, [
      { type: "scene-heading", text },
      { type: "scene-heading", text },
    ]);
  });
});

test.describe("Paste of Write's elements", () => {
  const copied = [
    { type: "character", text: "MARA" },
    { type: "dialogue", text: "Hi." },
  ];
  const target = { type: "action", text: "Rain falls hard." };

  /** Imports the copied elements followed by an Action and copies the elements. */
  async function copyElements(page: Page) {
    await importScript(page, [...copied, target]);
    await selectAcrossParagraphs(page, [0, 0], [1, "Hi.".length]);
    const clipboard = await copySelection(page);
    expect(await copiedParagraphs(page, clipboard.html)).toEqual(copied);
  }

  test("in the middle of a paragraph of another type splits it around them", async ({ page }) => {
    await copyElements(page);

    await placeCaretAt(page, 2, "Rain ".length);
    await page.keyboard.press("ControlOrMeta+v");

    // The first element joins the text before the caret and keeps the paragraph's type; the
    // last one takes the text after it.
    await expectParagraphsSaved(page, [
      ...copied,
      { type: "action", text: "Rain MARA" },
      { type: "dialogue", text: "Hi.falls hard." },
    ]);
  });

  test("at the start of a non-empty paragraph gives it the first element's type", async ({
    page,
  }) => {
    await copyElements(page);

    await placeCaretAt(page, 2, 0);
    await page.keyboard.press("ControlOrMeta+v");

    await expectParagraphsSaved(page, [
      ...copied,
      { type: "character", text: "MARA" },
      { type: "dialogue", text: "Hi.Rain falls hard." },
    ]);
  });

  test("a word copied from a Character turns an empty Action into a Character", async ({
    page,
  }) => {
    await importScript(page, [
      { type: "character", text: "MARA (V.O.)" },
      { type: "action", text: "Rain falls." },
    ]);
    await editors(page).nth(1).click();
    await moveCaretInParagraph(page, "end");
    await page.keyboard.press("Enter");
    await expect
      .poll(() => renderedParagraphs(page))
      .toEqual([
        { type: "character", text: "MARA (V.O.)" },
        { type: "action", text: "Rain falls." },
        { type: "action", text: "" },
      ]);

    await selectAcrossParagraphs(page, [0, 0], [0, "MARA".length]);
    const clipboard = await copySelection(page);
    expect(await copiedParagraphs(page, clipboard.html)).toEqual([
      { type: "character", text: "MARA" },
    ]);
    await placeCaretAt(page, 2, 0);
    await page.keyboard.press("ControlOrMeta+v");

    await expectParagraphsSaved(page, [
      { type: "character", text: "MARA (V.O.)" },
      { type: "action", text: "Rain falls." },
      { type: "character", text: "MARA" },
    ]);
  });

  test.fixme("Undo after a multi-element paste returns to before the paste in one step (#327)", async ({
    page,
  }) => {
    await editors(page).first().click();
    await page.keyboard.type("Start.");
    await page.waitForTimeout(1000);
    const pasted = [...copied, { type: "action", text: "She goes." }];
    await writeClipboard(page, {
      "text/html": writeHtml(pasted),
      "text/plain": pasted.map(({ text }) => text).join("\n\n"),
    });
    await moveCaretInParagraph(page, "end");
    await page.keyboard.press("ControlOrMeta+v");
    const afterPaste = [{ type: "scene-heading", text: "Start." }, ...pasted];
    await expect.poll(() => renderedParagraphs(page)).toEqual(afterPaste);
    await page.waitForTimeout(1000);

    await page.keyboard.press("ControlOrMeta+z");
    await expect
      .poll(() => renderedParagraphs(page))
      .toEqual([{ type: "scene-heading", text: "Start." }]);
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expectParagraphsSaved(page, afterPaste);
  });

  test.fixme("pasting 200 elements finishes quickly and leaves the page responsive (#326)", async ({
    page,
  }) => {
    await editors(page).first().click();
    await page.keyboard.type("Start.");
    const pasted = actions(200);
    await writeClipboard(page, {
      "text/html": writeHtml(pasted),
      "text/plain": pasted.map(({ text }) => text).join("\n\n"),
    });
    await moveCaretInParagraph(page, "end");

    const started = Date.now();
    await page.keyboard.press("ControlOrMeta+v");
    await expect
      .poll(async () => (await renderedParagraphs(page)).length, { timeout: 5_000 })
      .toBe(201);
    expect(Date.now() - started).toBeLessThan(5_000);

    await page.keyboard.type("!");
    await expect(editors(page).last()).toHaveText("Action 200!", { timeout: 1_000 });
  });
});

test.describe("Cut", () => {
  test("across paragraphs, then paste back, restores them", async ({ page }) => {
    const script = everyType.slice(0, 4);
    await importScript(page, script);

    await selectAcrossParagraphs(page, [1, 0], [2, "MARA".length]);
    await page.keyboard.press("ControlOrMeta+x");
    await expect
      .poll(() => renderedParagraphs(page))
      .toEqual([script[0], { type: "action", text: "" }, script[3]]);
    const clipboard = await readClipboard(page);
    expect(await copiedParagraphs(page, clipboard.html)).toEqual(script.slice(1, 3));

    await page.keyboard.press("ControlOrMeta+v");

    await expectParagraphsSaved(page, script);
  });

  test("within one paragraph puts the text on the clipboard and saves the paragraph", async ({
    page,
  }) => {
    await importScript(page, [{ type: "action", text: "Mara walks in slowly." }]);

    await selectAcrossParagraphs(
      page,
      [0, "Mara walks in".length],
      [0, "Mara walks in slowly".length],
    );
    await page.keyboard.press("ControlOrMeta+x");

    await expect.poll(async () => (await readClipboard(page)).text).toBe(" slowly");
    await expectParagraphsSaved(page, [{ type: "action", text: "Mara walks in." }]);
  });

  test("Copy and Cut work across a page break", async ({ page }) => {
    const script = actions(70);
    await importScript(page, script);
    await expect.poll(() => pages(page).count()).toBeGreaterThan(1);
    const firstPageCount = await pages(page)
      .first()
      .locator(".paragraph[data-paragraph-id]")
      .count();
    expect(firstPageCount).toBeGreaterThan(5);
    expect(firstPageCount).toBeLessThan(65);
    // Five paragraphs on each side of the page break, as a drag from page 1 to page 2 selects.
    const first = firstPageCount - 5;
    const last = firstPageCount + 5;
    const selectSpan = () =>
      selectAcrossParagraphs(page, [first, 0], [last, script[last].text.length]);

    await selectSpan();
    const copied = await copySelection(page);
    expect(await copiedParagraphs(page, copied.html)).toEqual(script.slice(first, last + 1));
    expect(copied.text.split("\n\n")).toEqual(
      script.slice(first, last + 1).map(({ text }) => text),
    );

    await selectSpan();
    await page.keyboard.press("ControlOrMeta+x");
    const cut = await readClipboard(page);
    expect(await copiedParagraphs(page, cut.html)).toEqual(script.slice(first, last + 1));
    await expectParagraphsSaved(page, [
      ...script.slice(0, first),
      { type: "action", text: "" },
      ...script.slice(last + 1),
    ]);
    await expect(paragraphs(page)).toHaveCount(70 - (last - first));
  });
});
