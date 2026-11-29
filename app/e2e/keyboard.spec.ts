import { expect, type Page, test } from "@playwright/test";
import {
  expectParagraphsSaved,
  openFreshDraft,
  renderedParagraphs,
  selectAcrossParagraphs,
  typeParagraphs,
} from "./helpers";

const lastType = async (page: Page) => (await renderedParagraphs(page)).at(-1)?.type;

// The order Tab cycles element types in, starting after Scene Heading.
const tabOrder = [
  "action",
  "character",
  "dialogue",
  "parenthetical",
  "transition",
  "shot",
  "general",
  "scene-heading",
];

const threeParagraphs = ["INT. HOUSE - DAY", "Mara walks in.", "Rain falls."];

test.beforeEach(async ({ page }) => {
  await openFreshDraft(page);
});

test("Enter at the end of each element type starts the expected next element", async ({
  page,
}) => {
  const cases = [
    ["scene-heading", "action"],
    ["action", "action"],
    ["character", "dialogue"],
    ["dialogue", "action"],
    ["parenthetical", "dialogue"],
    ["transition", "action"],
    ["shot", "action"],
    ["general", "action"],
  ];
  const expected: { type: string; text: string }[] = [];

  await page.locator(".paragraph-editor").first().click();
  for (const [index, [type, next]] of cases.entries()) {
    await page.keyboard.type(`Line ${index}`);
    while ((await lastType(page)) !== type) await page.keyboard.press("Tab");
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await renderedParagraphs(page)).length).toBe(index + 2);
    expect(await lastType(page)).toBe(next);
    expected.push({ type, text: `Line ${index}` });
  }
  expected.push({ type: "action", text: "" });

  await page.getByLabel("Screenplay title").focus();
  await expectParagraphsSaved(page, expected);
});

test("Enter mid-paragraph inserts a line break instead of a new element", async ({ page }) => {
  await typeParagraphs(page, ["Mara walks in."]);
  await page.keyboard.press("Home");
  for (let index = 0; index < 4; index++) await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await page.keyboard.type("X");

  await expectParagraphsSaved(page, [{ type: "scene-heading", text: "Mara\nX walks in." }]);
});

test("Shift+Enter at the end of a paragraph inserts a line break in the same element", async ({
  page,
}) => {
  test.fail(true, "https://github.com/sssubscript/write/issues/88");
  await typeParagraphs(page, ["INT. HOUSE", "Mara walks in."]);
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("She sits.");

  await expectParagraphsSaved(page, [
    { type: "scene-heading", text: "INT. HOUSE" },
    { type: "action", text: "Mara walks in.\nShe sits." },
  ]);
});

test("Tab cycles through all eight element types in order and wraps", async ({ page }) => {
  await typeParagraphs(page, ["MARA"]);
  expect(await lastType(page)).toBe("scene-heading");

  for (const type of tabOrder) {
    await page.keyboard.press("Tab");
    await expect.poll(() => lastType(page)).toBe(type);
  }
  await page.keyboard.press("Tab");
  await expect.poll(() => lastType(page)).toBe("action");

  await expectParagraphsSaved(page, [{ type: "action", text: "MARA" }]);
});

test("Shift+Tab cycles element types backwards", async ({ page }) => {
  test.fail(true, "https://github.com/sssubscript/write/issues/79");
  await typeParagraphs(page, ["MARA"]);

  for (const type of [...tabOrder].reverse().slice(1)) {
    await page.keyboard.press("Shift+Tab");
    await expect.poll(() => lastType(page), { timeout: 2000 }).toBe(type);
  }
  await page.keyboard.press("Shift+Tab");
  await expect.poll(() => lastType(page), { timeout: 2000 }).toBe("general");

  await expectParagraphsSaved(page, [{ type: "general", text: "MARA" }]);
});

test("Undo after Tab restores the previous element type", async ({ page }) => {
  await typeParagraphs(page, ["INT. HOUSE", "Mara walks in."]);
  // Pause past the undo manager's 500 ms capture window so typing and Tab are separate steps.
  await page.waitForTimeout(600);
  await page.keyboard.press("Tab");
  await expect.poll(() => lastType(page)).toBe("character");

  await page.keyboard.press("ControlOrMeta+z");

  await expectParagraphsSaved(page, [
    { type: "scene-heading", text: "INT. HOUSE" },
    { type: "action", text: "Mara walks in." },
  ]);
});

test.describe("over a selection spanning paragraphs", () => {
  test.beforeEach(() => {
    test.fail(true, "https://github.com/sssubscript/write/issues/77");
  });

  test("typing a character replaces the selection and joins the paragraphs", async ({ page }) => {
    await typeParagraphs(page, threeParagraphs);
    await selectAcrossParagraphs(page, [0, 4], [1, 4]);
    await page.keyboard.type("X");

    await expectParagraphsSaved(page, [
      { type: "scene-heading", text: "INT.X walks in." },
      { type: "action", text: "Rain falls." },
    ]);
  });

  test("cutting removes the selected paragraphs", async ({ page }) => {
    await typeParagraphs(page, threeParagraphs);
    await selectAcrossParagraphs(page, [0, 4], [2, 4]);
    await page.keyboard.press("ControlOrMeta+x");
    await page.getByLabel("Screenplay title").focus();

    await expectParagraphsSaved(page, [{ type: "scene-heading", text: "INT. falls." }]);
  });

  test("Enter deletes the selection first", async ({ page }) => {
    await typeParagraphs(page, threeParagraphs);
    await selectAcrossParagraphs(page, [0, 4], [1, 4]);
    await page.keyboard.press("Enter");
    await page.getByLabel("Screenplay title").focus();

    // Whether Enter then splits or breaks the line, the selected text must be gone everywhere.
    const joinedText = async () =>
      (await renderedParagraphs(page)).map(({ text }) => text.replaceAll("\n", "")).join("|");
    await expect.poll(joinedText, { timeout: 2000 }).toMatch(/^INT\.\|? walks in\.\|Rain falls\.$/);
    await page.waitForTimeout(600);
    await page.reload();
    await expect.poll(joinedText, { timeout: 2000 }).toMatch(/^INT\.\|? walks in\.\|Rain falls\.$/);
  });
});
