import { expect, type Page, test } from "@playwright/test";
import { expectParagraphsSaved, openFreshDraft, typeParagraphs } from "./helpers";

// Longer than the undo manager's 500 ms capture window, so each edit is its own undo step.
const pastCaptureWindow = (page: Page) => page.waitForTimeout(600);

const undo = (page: Page) => page.keyboard.press("ControlOrMeta+z");
const redo = (page: Page) => page.keyboard.press("ControlOrMeta+Shift+z");

test.beforeEach(async ({ page }) => {
  await openFreshDraft(page);
  await typeParagraphs(page, ["INT. HOUSE", "Mara walks in."]);
  await pastCaptureWindow(page);
});

test("Undo of typed text leaves the caret where the text was", async ({ page }) => {
  await page.keyboard.type(" Slowly.");
  await pastCaptureWindow(page);
  await undo(page);
  await expect(page.locator(".paragraph-editor").nth(1)).toHaveText("Mara walks in.");
  await page.keyboard.type("X");

  await expectParagraphsSaved(page, [
    { type: "scene-heading", text: "INT. HOUSE" },
    { type: "action", text: "Mara walks in.X" },
  ]);
});

test("Undo of a new paragraph returns the caret to the paragraph it came from", async ({
  page,
}) => {
  await page.keyboard.press("Enter");
  await expect(page.locator(".paragraph-editor")).toHaveCount(3);
  await pastCaptureWindow(page);
  await undo(page);
  await expect(page.locator(".paragraph-editor")).toHaveCount(2);
  await page.keyboard.type("Zed");
  await page.keyboard.press("Enter");
  await page.keyboard.type("More");

  await expectParagraphsSaved(page, [
    { type: "scene-heading", text: "INT. HOUSE" },
    { type: "action", text: "Mara walks in.Zed" },
    { type: "action", text: "More" },
  ]);
});

test("Redo puts the caret back after the redone paragraph and text", async ({ page }) => {
  await page.keyboard.press("Enter");
  await pastCaptureWindow(page);
  await page.keyboard.type("Beat.");
  await pastCaptureWindow(page);
  await undo(page);
  await undo(page);
  await expect(page.locator(".paragraph-editor")).toHaveCount(2);
  await redo(page);
  await redo(page);
  await expect(page.locator(".paragraph-editor").nth(2)).toHaveText("Beat.");
  await page.keyboard.type(" Again.");

  await expectParagraphsSaved(page, [
    { type: "scene-heading", text: "INT. HOUSE" },
    { type: "action", text: "Mara walks in." },
    { type: "action", text: "Beat. Again." },
  ]);
});

test("Toolbar Undo and Redo return focus to the editor at the caret", async ({ page }) => {
  await page.keyboard.type(" Slowly.");
  await pastCaptureWindow(page);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator(".paragraph-editor").nth(1)).toHaveText("Mara walks in.");
  await page.keyboard.type("Q");
  await pastCaptureWindow(page);
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("button", { name: "Redo" }).click();
  await page.keyboard.type("R");

  await expectParagraphsSaved(page, [
    { type: "scene-heading", text: "INT. HOUSE" },
    { type: "action", text: "Mara walks in.QR" },
  ]);
});
