import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  exportFdx,
  fdxDocument,
  importFdx,
  openFreshDraft,
  readClipboard,
  renderedParagraphs,
  selectAcrossParagraphs,
} from "./helpers";

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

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

const selectedText = (page: Page) => page.evaluate(() => window.getSelection()?.toString());

const importActions = async (page: Page, xml: string, texts: string[]) => {
  await importFdx(page, "Styles.fdx", fdxDocument(xml));
  await expect
    .poll(() => renderedParagraphs(page))
    .toEqual(texts.map((text) => ({ type: "action", text })));
};

test.beforeEach(async ({ page }) => {
  await openFreshDraft(page);
});

test("Cmd/Ctrl+B, I and U style the selection, which stays selected, and export as styled runs", async ({
  page,
}) => {
  await importActions(
    page,
    `<Paragraph Type="Action"><Text>She is not alone.</Text></Paragraph>
    <Paragraph Type="Action"><Text>Rain falls hard.</Text></Paragraph>`,
    ["She is not alone.", "Rain falls hard."],
  );

  await selectAcrossParagraphs(page, [0, 0], [0, 3]);
  await page.keyboard.press("ControlOrMeta+b");
  await selectAcrossParagraphs(page, [0, 7], [0, 10]);
  await page.keyboard.press("ControlOrMeta+i");
  await selectAcrossParagraphs(page, [0, 11], [0, 16]);
  await page.keyboard.press("ControlOrMeta+u");

  await expect
    .poll(() => renderedEmphasis(editor(page, 0)))
    .toEqual([
      emphasis("She", { bold: true }),
      emphasis("not", { italic: true }),
      emphasis("alone", { underline: true }),
    ]);
  await expect.poll(() => selectedText(page)).toBe("alone");
  await expect(editor(page, 0)).toHaveText("She is not alone.");

  // A selection across paragraphs is styled in each of them and stays selected.
  await selectAcrossParagraphs(page, [0, 11], [1, 4]);
  await page.keyboard.press("ControlOrMeta+b");
  await expect
    .poll(() => renderedEmphasis(editor(page, 0)))
    .toEqual([
      emphasis("She", { bold: true }),
      emphasis("not", { italic: true }),
      emphasis("alone", { bold: true, underline: true }),
      emphasis(".", { bold: true }),
    ]);
  await expect
    .poll(() => renderedEmphasis(editor(page, 1)))
    .toEqual([emphasis("Rain", { bold: true })]);
  await expect.poll(() => selectedText(page)).toMatch(/^alone\.[\s\S]*Rain$/);

  expect((await exportFdx(page)).xml).toContain(
    `<Text Style="Bold">She</Text><Text> is </Text><Text Style="Italic">not</Text><Text> </Text><Text Style="Bold+Underline">alone</Text><Text Style="Bold">.</Text></Paragraph>`,
  );

  // Pressing it again over text that is all bold removes the bold; undo puts it back. Exporting
  // moved focus to the menu, so select the text again first.
  await selectAcrossParagraphs(page, [0, 11], [1, 4]);
  await page.keyboard.press("ControlOrMeta+b");
  await expect.poll(() => renderedEmphasis(editor(page, 1))).toEqual([]);
  await page.keyboard.press("ControlOrMeta+z");
  await expect
    .poll(() => renderedEmphasis(editor(page, 1)))
    .toEqual([emphasis("Rain", { bold: true })]);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => renderedEmphasis(editor(page, 1))).toEqual([]);
  await expect
    .poll(() => renderedEmphasis(editor(page, 0)))
    .toEqual([
      emphasis("She", { bold: true }),
      emphasis("not", { italic: true }),
      emphasis("alone", { underline: true }),
    ]);
  await expect(editor(page, 0)).toHaveText("She is not alone.");
});

test("copies, cuts and pastes styled text within the script with its styles", async ({ page }) => {
  await importActions(
    page,
    `<Paragraph Type="Action"><Text>She is </Text><Text Style="Italic">not</Text><Text> </Text><Text Style="Bold+Underline">alone</Text><Text>.</Text></Paragraph>
    <Paragraph Type="Action"><Text Style="Bold">Rain</Text><Text> falls.</Text></Paragraph>`,
    ["She is not alone.", "Rain falls."],
  );

  // Copy "not alone" and paste it right after the bold "Rain": it keeps its own styles rather
  // than taking Rain's bold.
  await selectAcrossParagraphs(page, [0, 7], [0, 16]);
  await page.keyboard.press("ControlOrMeta+c");
  await expect
    .poll(async () => (await readClipboard(page)).html)
    .toContain("data-screenplay-styles");
  await selectAcrossParagraphs(page, [1, 4], [1, 4]);
  await page.keyboard.press("ControlOrMeta+v");
  await expect(editor(page, 1)).toHaveText("Rainnot alone falls.");
  await expect
    .poll(() => renderedEmphasis(editor(page, 1)))
    .toEqual([
      emphasis("Rain", { bold: true }),
      emphasis("not", { italic: true }),
      emphasis("alone", { bold: true, underline: true }),
    ]);

  // Cut the italic "not" from the first paragraph and paste it at its end.
  await selectAcrossParagraphs(page, [0, 7], [0, 10]);
  await page.keyboard.press("ControlOrMeta+x");
  await expect(editor(page, 0)).toHaveText("She is  alone.");
  await selectAcrossParagraphs(page, [0, 14], [0, 14]);
  await page.keyboard.press("ControlOrMeta+v");
  await expect(editor(page, 0)).toHaveText("She is  alone.not");
  await expect
    .poll(() => renderedEmphasis(editor(page, 0)))
    .toEqual([
      emphasis("alone", { bold: true, underline: true }),
      emphasis("not", { italic: true }),
    ]);

  const { xml } = await exportFdx(page);
  expect(xml).toContain(
    `<Text>She is  </Text><Text Style="Bold+Underline">alone</Text><Text>.</Text><Text Style="Italic">not</Text></Paragraph>`,
  );
  expect(xml).toContain(
    `<Text Style="Bold">Rain</Text><Text Style="Italic">not</Text><Text> </Text><Text Style="Bold+Underline">alone</Text><Text> falls.</Text></Paragraph>`,
  );
});
