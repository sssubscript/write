import { expect, type Page, test } from "@playwright/test";
import { moveCaretInParagraph, openFreshDraft, paragraphs, renderedParagraphs } from "./helpers";

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

test.beforeEach(async ({ page }) => {
  await openFreshDraft(page);
});

const editors = (page: Page) => page.locator(".paragraph-editor");

/** Waits for the paragraphs to settle, then reloads and returns what the local draft kept. */
async function reloadedParagraphs(page: Page, expected: { type: string; text: string }[]) {
  await expect.poll(() => renderedParagraphs(page)).toEqual(expected);
  // Edits are signed and committed shortly after typing stops.
  await page.waitForTimeout(800);
  await page.reload();
  await expect(paragraphs(page).first()).toBeVisible();
  await expect.poll(() => renderedParagraphs(page)).toEqual(expected);
}

/** Selects from the start of the first editor to the end of the `last`th, as a drag would. */
const selectEditors = (page: Page, last: number) =>
  page.evaluate((lastIndex) => {
    const elements = document.querySelectorAll(".paragraph-editor");
    const range = document.createRange();
    range.setStart(elements[0], 0);
    range.setEnd(elements[lastIndex], elements[lastIndex].childNodes.length);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  }, last);

test("pasting Write's own copied elements saves them as typed elements", async ({ page }) => {
  await editors(page).first().click();
  await page.keyboard.type("INT. HOUSE - DAY");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Mara walks in.");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Rain falls.");
  await expect.poll(async () => (await renderedParagraphs(page)).length).toBe(3);

  await selectEditors(page, 1);
  await page.keyboard.press("ControlOrMeta+c");
  await editors(page).nth(2).click();
  await moveCaretInParagraph(page, "end");
  await page.keyboard.press("ControlOrMeta+v");

  await reloadedParagraphs(page, [
    { type: "scene-heading", text: "INT. HOUSE - DAY" },
    { type: "action", text: "Mara walks in." },
    { type: "action", text: "Rain falls." },
    { type: "scene-heading", text: "INT. HOUSE - DAY" },
    { type: "action", text: "Mara walks in." },
  ]);
});

test("pasting rich text from another app saves its plain text", async ({ page }) => {
  await editors(page).first().click();
  await page.keyboard.type("Rain falls.");
  await page.evaluate(async () => {
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/html": new Blob(["<div><b>BOLD</b></div><div>NEXT</div>"], { type: "text/html" }),
        "text/plain": new Blob([" BOLD NEXT"], { type: "text/plain" }),
      }),
    ]);
  });
  await page.keyboard.press("ControlOrMeta+v");

  await expect(page.locator(".paragraph-editor b")).toHaveCount(0);
  await reloadedParagraphs(page, [{ type: "scene-heading", text: "Rain falls. BOLD NEXT" }]);
});

test("typing after a paste continues where the pasted text ends", async ({ page }) => {
  await editors(page).first().click();
  await page.keyboard.type("INT. KITCHEN");
  await moveCaretInParagraph(page, "start");
  for (const _ of "INT.") await page.keyboard.press("ArrowRight");
  await page.evaluate(() => navigator.clipboard.writeText("ABC"));
  await page.keyboard.press("ControlOrMeta+v");
  await expect
    .poll(() => renderedParagraphs(page))
    .toEqual([{ type: "scene-heading", text: "INT.ABC KITCHEN" }]);
  await page.keyboard.type("Z");

  await reloadedParagraphs(page, [{ type: "scene-heading", text: "INT.ABCZ KITCHEN" }]);
});

test("pasting a few hundred copied elements finishes promptly (#326)", async ({ page }) => {
  const count = 240;
  await editors(page).first().click();
  await page.keyboard.type("Start.");
  await page.evaluate(async (lines) => {
    const html = Array.from(
      { length: lines },
      (_, index) => `<div data-screenplay-type="action">Line ${index + 1}</div>`,
    ).join("");
    await navigator.clipboard.write([
      new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }) }),
    ]);
  }, count);

  const started = Date.now();
  // Each element used to re-render the whole script, so this froze the page for ~40 s.
  await page.keyboard.press("ControlOrMeta+v");
  await expect(editors(page)).toHaveCount(count + 1, { timeout: 10_000 });
  await expect(editors(page).last()).toHaveText(`Line ${count}`);
  expect(Date.now() - started).toBeLessThan(10_000);
  await page.keyboard.type(" End.");

  await reloadedParagraphs(page, [
    { type: "scene-heading", text: "Start." },
    ...Array.from({ length: count }, (_, index) => ({
      type: "action",
      text: index === count - 1 ? `Line ${count} End.` : `Line ${index + 1}`,
    })),
  ]);
});

test("one undo removes a paste of several elements and one redo restores it (#327)", async ({
  page,
}) => {
  await editors(page).first().click();
  await page.keyboard.type("Start.");
  // Let the typing become an undo step of its own before pasting.
  await page.waitForTimeout(1000);
  await page.evaluate(async () => {
    const html = [
      '<div data-screenplay-type="character">MARA</div>',
      '<div data-screenplay-type="dialogue">Hi.</div>',
      '<div data-screenplay-type="action">She goes.</div>',
    ].join("");
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/html": new Blob([html], { type: "text/html" }),
        "text/plain": new Blob(["MARA\nHi.\nShe goes."], { type: "text/plain" }),
      }),
    ]);
  });
  await page.keyboard.press("ControlOrMeta+v");
  const pasted = [
    { type: "scene-heading", text: "Start." },
    { type: "character", text: "MARA" },
    { type: "dialogue", text: "Hi." },
    { type: "action", text: "She goes." },
  ];
  await expect.poll(() => renderedParagraphs(page)).toEqual(pasted);

  await page.keyboard.press("ControlOrMeta+z");
  await expect
    .poll(() => renderedParagraphs(page))
    .toEqual([{ type: "scene-heading", text: "Start." }]);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect.poll(() => renderedParagraphs(page)).toEqual(pasted);
});
