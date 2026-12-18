import { expect, test } from "@playwright/test";
import { fdxDocument, importFdx, renderedParagraphs } from "./helpers";
test("shot", async ({ page }) => {
  const acts = Array.from({ length: 50 }, (_, i) => ({ type: "Action", text: `Action ${i + 1}` }));
  await importFdx(page, "Pages.fdx", fdxDocument(acts));
  await expect.poll(async () => (await renderedParagraphs(page))[0]?.text).toBe("Action 1");
  const sections = page.locator("section.screenplay-page[data-page-number]");
  await expect(sections).toHaveCount(2);
  const lastFirst = sections.nth(0).locator(".paragraph-editor").last();
  await lastFirst.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" She crosses the room slowly and picks up the phone and listens to the silence for a while. ".repeat(3) + "The caret moved with it.");
  await sections.nth(1).scrollIntoViewIfNeeded();
  await sections.nth(1).locator(".paragraph").first().screenshot({ path: "/tmp/shot340-para.png" });
  await page.evaluate(() => document.querySelector('section[data-page-number="2"]')!.scrollIntoView());
  await sections.nth(1).screenshot({ path: "/tmp/shot340.png", clip: undefined });
});
