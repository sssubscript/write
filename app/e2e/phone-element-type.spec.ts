import { expect, type Page, test } from "@playwright/test";
import { openFreshDraft, paragraphs, renderedParagraphs } from "./helpers";

// A touch phone. Set touch explicitly so this file never inherits a desktop context.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const heading = "INT. VERY LONG LOCATION NAME OF THE OLD HOUSE - DAY";
const editors = (page: Page) => page.locator(".paragraph-editor");
const typeSelect = (page: Page, index: number) =>
  paragraphs(page).nth(index).locator("select.element-type-select");

/** Types a long scene heading and an Action line, then taps back into the Action line. */
async function typeHeadingAndAction(page: Page) {
  await openFreshDraft(page);
  await editors(page).first().tap();
  await page.keyboard.type(heading);
  await page.keyboard.press("Enter");
  await page.keyboard.type("Action line.");
  await expect.poll(async () => (await renderedParagraphs(page)).length).toBe(2);
  // Tap the heading first so emulated hover lands there, then put the caret in the Action line.
  await editors(page).first().tap();
  await editors(page).nth(1).tap();
  await expect(paragraphs(page).nth(1)).toHaveClass(/is-active/);
}

test.describe("element type select on a touch phone", () => {
  test("shows only on the paragraph with the caret, above its text", async ({ page }) => {
    await typeHeadingAndAction(page);
    await expect(typeSelect(page, 1)).toBeVisible();
    await expect(typeSelect(page, 0)).toBeHidden();

    const select = await typeSelect(page, 1).boundingBox();
    const text = await editors(page).nth(1).boundingBox();
    if (!select || !text) throw new Error("missing layout box");
    expect(select.y + select.height).toBeLessThanOrEqual(text.y);
    expect(select.x + select.width).toBeLessThanOrEqual(390);
  });

  test("a tap on the select reaches it and changes the paragraph's type", async ({ page }) => {
    await typeHeadingAndAction(page);
    const hit = await typeSelect(page, 1).evaluate((select) => {
      const box = select.getBoundingClientRect();
      return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === select;
    });
    expect(hit).toBe(true);

    await typeSelect(page, 1).tap();
    await expect(typeSelect(page, 1)).toBeFocused();
    await expect(typeSelect(page, 1)).toBeVisible();
    await typeSelect(page, 1).selectOption("character");
    await expect
      .poll(async () => (await renderedParagraphs(page)).map(({ type }) => type))
      .toEqual(["scene-heading", "character"]);
  });
});

test("in Annotate mode the active paragraph shows no select and keeps its text in place", async ({
  page,
}) => {
  await openFreshDraft(page);
  await editors(page).first().tap();
  await page.keyboard.type("INT. LAB - NIGHT");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Maria walks to the window and stares.");
  await expect.poll(async () => (await renderedParagraphs(page)).length).toBe(2);
  await expect(paragraphs(page).nth(1)).toHaveClass(/is-active/);

  await page.getByRole("tablist", { name: "Mode" }).getByRole("tab", { name: "Annotate" }).tap();
  const selectable = paragraphs(page).nth(1).locator(".annotation-selectable");
  await expect(selectable).toBeVisible();
  await expect(typeSelect(page, 1)).toBeHidden();

  // The highlight layer and the text editor line up with the selectable text again.
  const boxes = await paragraphs(page)
    .nth(1)
    .evaluate((paragraph) =>
      [".annotation-selectable", ".annotation-backdrop", ".paragraph-editor"].map(
        (selector) => paragraph.querySelector(selector)?.getBoundingClientRect().top,
      ),
    );
  expect(boxes[0]).toBeDefined();
  expect(new Set(boxes).size).toBe(1);
});
