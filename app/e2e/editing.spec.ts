import { expect, test } from "@playwright/test";
import { openFreshDraft, renderedParagraphs } from "./helpers";

test.beforeEach(async ({ page }) => {
  await openFreshDraft(page);
});

test("Backspace in an empty paragraph moves the caret to the end of the previous one", async ({
  page,
}) => {
  const first = page.locator(".paragraph-editor").first();
  await first.click();
  await page.keyboard.type("MARA");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Hi.");
  await expect.poll(async () => (await renderedParagraphs(page)).length).toBe(2);

  for (let index = 0; index < 4; index++) await page.keyboard.press("Backspace");
  await expect.poll(async () => (await renderedParagraphs(page)).length).toBe(1);
  expect(
    await page.evaluate(() => {
      const selection = window.getSelection();
      return { node: selection?.anchorNode?.textContent, offset: selection?.anchorOffset };
    }),
  ).toEqual({ node: "MARA", offset: 4 });

  await page.keyboard.type("Z");
  await expect.poll(async () => (await renderedParagraphs(page))[0]?.text).toBe("MARAZ");
});

/** Types the paragraphs from issue #77 and selects from `start` in one to `end` in another. */
async function selectAcrossParagraphs(
  page: import("@playwright/test").Page,
  start: [number, number],
  end: [number, number],
) {
  await page.locator(".paragraph-editor").first().click();
  await page.keyboard.type("INT. HOUSE - DAY");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Mara walks in.");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Rain falls.");
  await expect.poll(async () => (await renderedParagraphs(page)).length).toBe(3);
  await page.evaluate(
    ([[startIndex, startOffset], [endIndex, endOffset]]) => {
      const editors = document.querySelectorAll(".paragraph-editor");
      const range = document.createRange();
      range.setStart(editors[startIndex].firstChild!, startOffset);
      range.setEnd(editors[endIndex].firstChild!, endOffset);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
    },
    [start, end] as const,
  );
}

const textsAfterReload = async (page: import("@playwright/test").Page) => {
  // Wait past the edit commit debounce so the reload reads the saved document.
  await page.waitForTimeout(600);
  await page.reload();
  await expect(page.locator(".paragraph-editor").first()).toBeVisible();
  return (await renderedParagraphs(page)).map((paragraph) => paragraph.text);
};

test("typing over a selection across paragraphs replaces it in the saved script", async ({
  page,
}) => {
  await selectAcrossParagraphs(page, [0, 4], [1, 4]);
  await page.keyboard.type("X");
  await expect
    .poll(async () => (await renderedParagraphs(page)).map((paragraph) => paragraph.text))
    .toEqual(["INT.X walks in.", "Rain falls."]);
  expect(await textsAfterReload(page)).toEqual(["INT.X walks in.", "Rain falls."]);
});

test("cutting a selection across paragraphs removes it from the saved script", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await selectAcrossParagraphs(page, [0, 4], [2, 4]);
  await page.keyboard.press("ControlOrMeta+X");
  await expect
    .poll(async () => (await renderedParagraphs(page)).map((paragraph) => paragraph.text))
    .toEqual(["INT. falls."]);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("Mara walks in.");
  expect(await textsAfterReload(page)).toEqual(["INT. falls."]);
});

test("Enter over a selection across paragraphs deletes it before breaking", async ({ page }) => {
  await selectAcrossParagraphs(page, [0, 4], [1, 4]);
  await page.keyboard.press("Enter");
  await expect
    .poll(async () => (await renderedParagraphs(page)).map((paragraph) => paragraph.text))
    .toEqual(["INT.\n walks in.", "Rain falls."]);
  expect(await textsAfterReload(page)).toEqual(["INT.\n walks in.", "Rain falls."]);
});

// IME and on-screen keyboards insert text without a keydown the key handlers can act on.
test("text input without a key press over a selection across paragraphs replaces it in the saved script", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await selectAcrossParagraphs(page, [0, 4], [1, 4]);
  await page.keyboard.insertText("X");
  await expect
    .poll(async () => (await renderedParagraphs(page)).map((paragraph) => paragraph.text))
    .toEqual(["INT.X walks in.", "Rain falls."]);
  // React re-renders every paragraph when the mode changes, so a paragraph element the browser
  // removed on its own would make it throw from removeChild.
  await page.getByRole("tablist", { name: "Mode" }).getByRole("tab", { name: "Annotate" }).click();
  await expect(page.locator("textarea[data-paragraph-id]")).toHaveCount(2);
  expect(await textsAfterReload(page)).toEqual(["INT.X walks in.", "Rain falls."]);
  expect(errors).toEqual([]);
});

