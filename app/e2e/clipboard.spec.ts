import { expect, type Page, test } from "@playwright/test";
import {
  expectParagraphsSaved,
  moveCaretInParagraph,
  openFreshDraft,
  paragraphs,
  renderedParagraphs,
  selectAcrossParagraphs,
  typeParagraphs,
} from "./helpers";

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

const threeParagraphs = ["INT. HOUSE - DAY", "Mara walks in.", "Rain falls."];

/** Puts `items` (MIME type → text) on the system clipboard. */
const writeClipboard = (page: Page, items: Record<string, string>) =>
  page.evaluate(async (entries) => {
    const blobs = Object.fromEntries(
      Object.entries(entries).map(([type, text]) => [type, new Blob([text], { type })]),
    );
    await navigator.clipboard.write([new ClipboardItem(blobs)]);
  }, items);

/** Reads the system clipboard's plain text and HTML. */
const readClipboard = (page: Page) =>
  page.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    const read = async (type: string) =>
      item.types.includes(type) ? (await item.getType(type)).text() : "";
    return { text: await read("text/plain"), html: await read("text/html") };
  });

/** Places the caret at the end of the last paragraph. */
async function caretAtEndOfLastParagraph(page: Page) {
  await page.locator(".paragraph-editor").last().click();
  await moveCaretInParagraph(page, "end");
}

/** Waits past the edit commit debounce, reloads, and returns the saved paragraphs. */
async function reloadedParagraphs(page: Page) {
  await page.waitForTimeout(600);
  await page.reload();
  await expect(page.locator(".paragraph[data-paragraph-id]").first()).toBeVisible();
  return renderedParagraphs(page);
}

test.beforeEach(async ({ page }) => {
  await openFreshDraft(page);
});

test("pasting multi-line plain text is saved", async ({ page }) => {
  await typeParagraphs(page, threeParagraphs);
  await writeClipboard(page, { "text/plain": "Thunder.\nLightning." });
  await caretAtEndOfLastParagraph(page);
  await page.keyboard.press("ControlOrMeta+v");

  await expect
    .poll(async () => (await renderedParagraphs(page)).map(({ text }) => text).join("\n"))
    .toContain("Rain falls.Thunder.\nLightning.");
  const onScreen = await renderedParagraphs(page);
  expect(await reloadedParagraphs(page)).toEqual(onScreen);
});

test("copying paragraphs puts indented plain text and styled HTML on the clipboard", async ({
  page,
}) => {
  await typeParagraphs(page, ["INT. HOUSE - DAY", "MARA", "Hello."]);
  // The second paragraph starts as Action; Tab makes it Character, and Enter after it Dialogue.
  await page.locator(".paragraph-editor").nth(1).click();
  await page.keyboard.press("Tab");
  await page.locator(".paragraph-editor").nth(2).click();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expectParagraphsSaved(page, [
    { type: "scene-heading", text: "INT. HOUSE - DAY" },
    { type: "character", text: "MARA" },
    { type: "dialogue", text: "Hello." },
  ]);

  await selectAcrossParagraphs(page, [0, 0], [2, "Hello.".length]);
  await page.keyboard.press("ControlOrMeta+c");

  const clipboard = await readClipboard(page);
  expect(clipboard.text).toBe(
    `INT. HOUSE - DAY\n\n${" ".repeat(20)}MARA\n\n${" ".repeat(10)}Hello.`,
  );
  const blocks = await page.evaluate((html) => {
    const container = document.createElement("div");
    container.innerHTML = html;
    return Array.from(container.querySelectorAll("div")).map((element) => ({
      text: element.textContent,
      style: element.getAttribute("style") || "",
    }));
  }, clipboard.html);
  expect(blocks.map(({ text }) => text)).toEqual(["INT. HOUSE - DAY", "MARA", "Hello."]);
  expect(blocks[0].style).toContain("text-transform:uppercase");
  expect(blocks[1].style).toContain("margin-left:205px");
  expect(blocks[2].style).toContain("margin-left:100px");
});

test("copying lower-case headings, characters, and transitions puts them in upper case", async ({
  page,
}) => {
  const typed = [
    { type: "scene-heading", text: "int. house - day" },
    { type: "character", text: "mara" },
    { type: "parenthetical", text: "(quietly)" },
    { type: "dialogue", text: "Hello there." },
    { type: "transition", text: "cut to:" },
  ];
  await typeParagraphs(
    page,
    typed.map(({ text }) => text),
  );
  for (const [index, { type }] of typed.entries()) {
    await paragraphs(page).nth(index).locator("select.element-type-select").selectOption(type);
  }
  await expectParagraphsSaved(page, typed);

  await selectAcrossParagraphs(page, [0, 0], [4, "cut to:".length]);
  await page.keyboard.press("ControlOrMeta+c");

  const clipboard = await readClipboard(page);
  expect(clipboard.text).toBe(
    [
      "INT. HOUSE - DAY",
      `${" ".repeat(20)}MARA`,
      `${" ".repeat(15)}(quietly)`,
      `${" ".repeat(10)}Hello there.`,
      `${" ".repeat(53)}CUT TO:`,
    ].join("\n\n"),
  );
  const htmlTexts = await page.evaluate((html) => {
    const container = document.createElement("div");
    container.innerHTML = html;
    return Array.from(container.querySelectorAll("div")).map((element) => element.textContent);
  }, clipboard.html);
  expect(htmlTexts).toEqual(["INT. HOUSE - DAY", "MARA", "(quietly)", "Hello there.", "CUT TO:"]);

  // Pasting Write's own copy back keeps the letter case the writer typed.
  await caretAtEndOfLastParagraph(page);
  await page.keyboard.press("Enter");
  await page.keyboard.press("ControlOrMeta+v");
  await expect
    .poll(async () => (await renderedParagraphs(page)).slice(-typed.length))
    .toEqual(typed);
});
