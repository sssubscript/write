import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  exportFdx,
  fdxDocument,
  importFdx,
  moveCaretInParagraph,
  openFreshDraft,
  renderedParagraphs,
} from "./helpers";

const styledAction = `<Paragraph Type="Action"><Text>She is </Text><Text Style="Italic">not</Text><Text> </Text><Text Style="Bold+Underline">alone</Text><Text>.</Text></Paragraph>`;

const styledRuns = `<Text>She is </Text><Text Style="Italic">not</Text><Text> </Text><Text Style="Bold+Underline">alone</Text><Text>.</Text>`;

/** The text and computed emphasis of every styled span inside `root`. */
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

const expectedEmphasis = [
  { text: "not", bold: false, italic: true, underline: false },
  { text: "alone", bold: true, italic: false, underline: true },
];

const actionEditor = (page: Page) => page.locator(".paragraph-action .paragraph-editor").first();

test.beforeEach(async ({ page }) => {
  await openFreshDraft(page);
});

test("imports styled runs, shows their emphasis, and exports them as styled runs", async ({
  page,
}) => {
  await importFdx(
    page,
    "Styled.fdx",
    fdxDocument(`<Paragraph Type="Scene Heading"><Text>INT. HALL - NIGHT</Text></Paragraph>
    ${styledAction}
    <Paragraph Type="Action"><Text>Plain </Text><Text>text.</Text></Paragraph>`),
  );

  await expect
    .poll(() => renderedParagraphs(page))
    .toEqual([
      { type: "scene-heading", text: "INT. HALL - NIGHT" },
      { type: "action", text: "She is not alone." },
      { type: "action", text: "Plain text." },
    ]);
  await expect.poll(() => renderedEmphasis(actionEditor(page))).toEqual(expectedEmphasis);

  // Annotate mode shows the same emphasis on the text you select for notes.
  const modes = page.getByRole("tablist", { name: "Mode" });
  await modes.getByRole("tab", { name: "Annotate" }).click();
  await expect
    .poll(() => renderedEmphasis(page.locator(".paragraph-action .annotation-selectable").first()))
    .toEqual(expectedEmphasis);
  await modes.getByRole("tab", { name: "Write" }).click();

  const exported = await exportFdx(page);
  expect(exported.xml).toContain(styledRuns);
  expect(exported.xml).toMatch(/"><Text>INT\. HALL - NIGHT<\/Text><\/Paragraph>/);
  expect(exported.xml).toMatch(/"><Text>Plain text\.<\/Text><\/Paragraph>/);

  // Import -> export -> re-import keeps every styled range. The scene heading is changed in the
  // re-imported file so the new script can be told apart from the first import.
  await importFdx(
    page,
    "Styled again.fdx",
    exported.xml.replace("INT. HALL - NIGHT", "INT. HALL - DAY"),
  );
  await expect(page.locator(".paragraph-scene-heading .paragraph-editor")).toHaveText(
    "INT. HALL - DAY",
  );
  await expect.poll(() => renderedEmphasis(actionEditor(page))).toEqual(expectedEmphasis);
  expect((await exportFdx(page)).xml).toContain(styledRuns);
});

test("keeps styles while typing inside a styled word, and keeps them after a reload", async ({
  page,
}) => {
  await importFdx(page, "Typing.fdx", fdxDocument(styledAction));
  const editor = actionEditor(page);
  await expect.poll(() => renderedEmphasis(editor)).toEqual(expectedEmphasis);

  // Put the caret after "alo" and type: the new letters take the word's styles, and the caret
  // stays where the typing happened.
  await editor.evaluate((element) => {
    const span = Array.from(element.querySelectorAll("[data-text-style]")).find(
      (node) => node.textContent === "alone",
    ) as HTMLElement;
    const range = document.createRange();
    range.setStart(span.firstChild as Node, 3);
    range.collapse(true);
    element.closest<HTMLElement>(".screenplay-editable")?.focus();
    const selection = window.getSelection() as Selection;
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await page.keyboard.type("oo");
  await expect(editor).toHaveText("She is not alooone.");
  await moveCaretInParagraph(page, "end");
  await page.keyboard.type(" Really.");

  await expect(editor).toHaveText("She is not alooone. Really.");
  await expect
    .poll(() => renderedEmphasis(editor))
    .toEqual([expectedEmphasis[0], { ...expectedEmphasis[1], text: "alooone" }]);

  await page.waitForTimeout(800);
  await page.reload();
  await expect(actionEditor(page)).toHaveText("She is not alooone. Really.");
  await expect
    .poll(() => renderedEmphasis(actionEditor(page)))
    .toEqual([expectedEmphasis[0], { ...expectedEmphasis[1], text: "alooone" }]);
  expect((await exportFdx(page)).xml).toContain(
    `<Text>She is </Text><Text Style="Italic">not</Text><Text> </Text><Text Style="Bold+Underline">alooone</Text><Text>. Really.</Text>`,
  );
});
