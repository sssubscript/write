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
