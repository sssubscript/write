import { expect, type Page, test } from "@playwright/test";
import { moveCaretInParagraph, openFreshDraft, renderedParagraphs } from "./helpers";

const editors = (page: Page) => page.locator(".paragraph-editor[data-paragraph-id]");

/** Types two paragraphs and highlights `Mara` in the second through Annotate mode. */
async function draftWithHighlight(page: Page) {
  await editors(page).first().click();
  await page.keyboard.type("INT. ROOM - DAY");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Mara waits.");
  await expect(editors(page)).toHaveCount(2);

  await page.getByRole("tab", { name: "Annotate" }).click();
  await page.getByRole("button", { name: "Highlight" }).click();
  const textarea = page.locator("textarea[data-paragraph-id]").nth(1);
  await textarea.evaluate((element: HTMLTextAreaElement) => element.setSelectionRange(0, 4));
  await textarea.dispatchEvent("mouseup");
  await page.getByRole("button", { name: "Sign and add" }).click();

  await page.getByRole("tab", { name: "Write" }).click();
  await expect(page.locator(".annotation-backdrop")).toHaveCount(1);
}

test.beforeEach(async ({ page }) => {
  await openFreshDraft(page);
});

test("Backspace at the start of an annotated paragraph keeps its editor and saves typing", async ({
  page,
}) => {
  await draftWithHighlight(page);

  await editors(page).nth(1).click();
  await moveCaretInParagraph(page, "start");
  await page.keyboard.press("Backspace");
  await page.keyboard.type("X");

  await expect(editors(page)).toHaveCount(2);
  await expect(page.locator(".annotation-backdrop").first()).toHaveText("XMara waits.");
  await expect
    .poll(() => renderedParagraphs(page))
    .toContainEqual({
      type: "action",
      text: "XMara waits.",
    });

  // Wait past the edit commit debounce, then confirm the typing survives a reload.
  await page.waitForTimeout(600);
  await page.reload();
  await expect
    .poll(() => renderedParagraphs(page))
    .toContainEqual({
      type: "action",
      text: "XMara waits.",
    });
});

test("Backspace twice from an empty paragraph after an annotated one keeps every editor", async ({
  page,
}) => {
  await draftWithHighlight(page);

  await editors(page).nth(1).click();
  await moveCaretInParagraph(page, "end");
  await page.keyboard.press("Enter");
  await expect(editors(page)).toHaveCount(3);
  await page.keyboard.press("Backspace");
  await expect(editors(page)).toHaveCount(2);
  await page.keyboard.press("Backspace");
  await page.keyboard.type("X");

  await expect(editors(page)).toHaveCount(2);
  const typed = async () =>
    (await renderedParagraphs(page)).map((paragraph) => paragraph.text).join("\n");
  await expect.poll(typed).toContain("X");

  // Wait past the edit commit debounce, then confirm the typing survives a reload.
  await page.waitForTimeout(600);
  const beforeReload = await typed();
  await page.reload();
  await expect.poll(typed).toBe(beforeReload);
});

test("a reload reopens the last-open script, not the original draft (#69)", async ({ page }) => {
  const title = page.getByLabel("Screenplay title");
  const scriptList = page.getByRole("navigation", { name: "Scripts" });
  await title.fill("Alpha");
  await title.press("Enter");
  await editors(page).first().click();
  await page.keyboard.type("INT. ALPHA - DAY");

  await page.getByRole("tab", { name: /Scripts/ }).click();
  await scriptList.getByRole("button", { name: /New script/ }).click();
  await page.getByLabel("Title", { exact: true }).fill("Beta");
  await page.getByRole("button", { name: "Create blank script" }).click();
  await expect(title).toHaveValue("Beta");

  // Switch to Alpha and back so Beta is open but not the newest script created.
  await scriptList.getByRole("button", { name: /Alpha/ }).click();
  await expect(title).toHaveValue("Alpha");
  await scriptList.getByRole("button", { name: /Beta/ }).click();
  await expect(title).toHaveValue("Beta");

  await page.reload();
  await expect(editors(page).first()).toBeVisible();
  await expect(title).toHaveValue("Beta");
});

test("Escape in the title field discards the typed title across a reload (#106)", async ({
  page,
}) => {
  const title = page.getByLabel("Screenplay title");
  await expect(title).toHaveValue("Untitled screenplay");
  await title.fill("Typed then escaped");
  await title.press("Escape");
  await expect(title).toHaveValue("Untitled screenplay");

  await page.reload();
  await expect(title).toHaveValue("Untitled screenplay");
});

test("the title field shows the normalised title after Enter (#106)", async ({ page }) => {
  const title = page.getByLabel("Screenplay title");
  await title.fill("   ");
  await title.press("Enter");
  await expect(title).toHaveValue("Untitled screenplay");

  await title.fill("Padded");
  await title.press("Enter");
  await title.fill("Padded   ");
  await title.press("Enter");
  await expect(title).toHaveValue("Padded");
});

test("Shift+Tab cycles the element type backward", async ({ page }) => {
  await editors(page).first().click();
  await page.keyboard.type("INT. ROOM - DAY");
  await page.keyboard.press("Enter");
  await expect(editors(page)).toHaveCount(2);

  await page.keyboard.press("Tab");
  await expect.poll(async () => (await renderedParagraphs(page))[1]?.type).toBe("character");

  await page.keyboard.press("Shift+Tab");
  await expect.poll(async () => (await renderedParagraphs(page))[1]?.type).toBe("action");

  await page.keyboard.press("Shift+Tab");
  await expect.poll(async () => (await renderedParagraphs(page))[1]?.type).toBe("scene-heading");
});

test("Enter at the start of a paragraph pushes it down and keeps the caret on it", async ({
  page,
}) => {
  await editors(page).first().click();
  await page.keyboard.type("INT. HOUSE - DAY");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Mara walks in.");
  await expect(editors(page)).toHaveCount(2);

  await moveCaretInParagraph(page, "start");
  await page.keyboard.press("Enter");
  await expect(editors(page)).toHaveCount(3);
  await page.keyboard.type("X");
  await expect
    .poll(() => renderedParagraphs(page))
    .toEqual([
      { type: "scene-heading", text: "INT. HOUSE - DAY" },
      { type: "action", text: "" },
      { type: "action", text: "XMara walks in." },
    ]);

  await editors(page).first().click();
  await moveCaretInParagraph(page, "start");
  await page.keyboard.press("Enter");
  await expect(editors(page)).toHaveCount(4);
  await page.keyboard.type("Y");
  await expect
    .poll(() => renderedParagraphs(page))
    .toEqual([
      { type: "scene-heading", text: "" },
      { type: "scene-heading", text: "YINT. HOUSE - DAY" },
      { type: "action", text: "" },
      { type: "action", text: "XMara walks in." },
    ]);
});
