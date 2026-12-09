import { expect, type Page, test } from "@playwright/test";
import {
  expectParagraphsSaved,
  moveCaretInParagraph,
  openFreshDraft,
  renderedParagraphs,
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

test.beforeEach(async ({ page }) => {
  await openFreshDraft(page);
});

test("Enter at the end of each element type starts the expected next element", async ({ page }) => {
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
    await moveCaretInParagraph(page, "end");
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
  await moveCaretInParagraph(page, "start");
  for (let index = 0; index < 4; index++) await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await page.keyboard.type("X");

  await expectParagraphsSaved(page, [{ type: "scene-heading", text: "Mara\nX walks in." }]);
});

test("Shift+Enter at the end of a paragraph inserts a line break in the same element", async ({
  page,
}) => {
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
  await typeParagraphs(page, ["MARA"]);

  for (const type of [...tabOrder].reverse().slice(1)) {
    await page.keyboard.press("Shift+Tab");
    await expect.poll(() => lastType(page)).toBe(type);
  }
  await page.keyboard.press("Shift+Tab");
  await expect.poll(() => lastType(page)).toBe("scene-heading");

  await expectParagraphsSaved(page, [{ type: "scene-heading", text: "MARA" }]);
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

// Edit › Undo and the context menu's Undo send a cancelable `beforeinput`; script-run
// `execCommand` skips it and changes the page before its `input`. Both run Write's undo history.
const nativeHistory = (page: Page, command: "undo" | "redo") =>
  page.evaluate((name) => document.execCommand(name), command);

const menuHistory = (page: Page, inputType: "historyUndo" | "historyRedo") =>
  page.evaluate((type) => {
    const event = new InputEvent("beforeinput", {
      inputType: type,
      bubbles: true,
      cancelable: true,
    });
    document.querySelector(".paragraph-editor")?.dispatchEvent(event);
    return event.defaultPrevented;
  }, inputType);

test("the browser's own Undo and Redo run Write's undo history", async ({ page }) => {
  const expectHeading = (text: string) =>
    expect.poll(() => renderedParagraphs(page)).toEqual([{ type: "scene-heading", text }]);
  await typeParagraphs(page, ["INT. HOUSE"]);
  // Pause past the undo manager's 500 ms capture window so each typing run is its own step.
  await page.waitForTimeout(600);
  await page.keyboard.type(" - DAY");
  await page.waitForTimeout(600);

  expect(await menuHistory(page, "historyUndo")).toBe(true);
  await expectHeading("INT. HOUSE");
  expect(await menuHistory(page, "historyRedo")).toBe(true);
  await expectHeading("INT. HOUSE - DAY");

  await nativeHistory(page, "undo");
  await expectHeading("INT. HOUSE");
  await nativeHistory(page, "redo");
  await expectHeading("INT. HOUSE - DAY");
  await page.waitForTimeout(600);
  await page.keyboard.type("!");
  await page.waitForTimeout(600);
  // After Write's own undo, the browser's Undo keeps stepping back through Write's history.
  await page.keyboard.press("ControlOrMeta+z");
  await expectHeading("INT. HOUSE - DAY");
  await nativeHistory(page, "undo");

  await expectParagraphsSaved(page, [{ type: "scene-heading", text: "INT. HOUSE" }]);
});

test("Tab keeps the caret where it was so typing continues in place", async ({ page }) => {
  await typeParagraphs(page, ["ONE", "two", "three"]);
  await moveCaretInParagraph(page, "start");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Tab");
  await expect.poll(() => lastType(page)).toBe("character");
  await page.keyboard.type("X");
  await moveCaretInParagraph(page, "end");
  await page.keyboard.press("Shift+Tab");
  await expect.poll(() => lastType(page)).toBe("action");
  await page.keyboard.type("Y");

  await expectParagraphsSaved(page, [
    { type: "scene-heading", text: "ONE" },
    { type: "action", text: "two" },
    { type: "action", text: "tXhreeY" },
  ]);
});

test("Tab keeps a selection within the paragraph selected", async ({ page }) => {
  await typeParagraphs(page, ["Mara walks in."]);
  await moveCaretInParagraph(page, "start");
  for (let index = 0; index < 4; index++) await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Tab");
  await expect.poll(() => lastType(page)).toBe("action");
  await page.keyboard.type("Bob");

  await expectParagraphsSaved(page, [{ type: "action", text: "Bob walks in." }]);
});

test("Choosing a ＋ Element menu item puts the caret in the new paragraph", async ({ page }) => {
  await typeParagraphs(page, ["INT. ROOM"]);
  await page.getByRole("button", { name: "＋ Element" }).click();
  await page.getByRole("menuitem", { name: "Character" }).click();
  await expect(page.getByRole("menu")).toBeHidden();
  await expect(page.getByRole("button", { name: "＋ Element" })).not.toBeFocused();
  await page.keyboard.type("BOB");

  await page.getByRole("button", { name: "＋ Element" }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("menuitem", { name: "Dialogue" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu")).toBeHidden();
  await page.keyboard.type("CLOSE ON me");

  await expect(page.getByRole("menu")).toBeHidden();
  await expectParagraphsSaved(page, [
    { type: "scene-heading", text: "INT. ROOM" },
    { type: "character", text: "BOB" },
    { type: "dialogue", text: "CLOSE ON me" },
  ]);
});
