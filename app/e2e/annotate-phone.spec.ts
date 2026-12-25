import { expect, type Page, test } from "@playwright/test";
import {
  fdxDocument,
  importFdx,
  openFreshDraft,
  renderedParagraphs,
  selectAnnotatable,
} from "./helpers";

// A touch phone. Set touch explicitly so this file never inherits a desktop context.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const PHONE_WIDTH = 390;
const ACTION = 1;

const script = [
  { type: "Scene Heading", text: "INT. KITCHEN - NIGHT" },
  { type: "Action", text: "Mara opens the door." },
];

const noteDialog = (page: Page) => page.getByRole("dialog");
const noteBody = (page: Page) =>
  noteDialog(page).getByPlaceholder("Add context for collaborators…");
const noteCards = (page: Page) => page.locator(".note-card");
const selectables = (page: Page) => page.locator(".annotation-selectable");
const modeTab = (page: Page, mode: "Write" | "Annotate") =>
  page.getByRole("tablist", { name: "Mode" }).getByRole("tab", { name: mode });

/** Imports the two-paragraph script and enters Annotate mode by tap or from the keyboard. */
async function openScriptInAnnotate(page: Page, input: "touch" | "keyboard" = "touch") {
  await openFreshDraft(page);
  await importFdx(page, "Kitchen.fdx", fdxDocument(script));
  await expect.poll(() => renderedParagraphs(page)).toHaveLength(script.length);
  if (input === "touch") await modeTab(page, "Annotate").tap();
  else {
    await modeTab(page, "Annotate").focus();
    await page.keyboard.press("Enter");
  }
  await expect(selectables(page).nth(ACTION)).toHaveText(script[ACTION].text);
}

/**
 * Selects text in an Annotate-mode paragraph through the Selection API only, firing no mouse
 * event, as a long-press or keyboard selection would leave it.
 */
async function selectWithoutMouse(page: Page, paragraph: number, start: number, end: number) {
  await selectables(page)
    .nth(paragraph)
    .evaluate(
      (root, [from, to]) => {
        const text = root.firstChild as Node;
        const range = document.createRange();
        range.setStart(text, from);
        range.setEnd(text, to);
        const selection = window.getSelection()!;
        selection.removeAllRanges();
        selection.addRange(range);
      },
      [start, end],
    );
}

test.describe("Annotate mode on a touch phone", () => {
  // #393: the note dialog only opens on mouseup.
  test.fixme("a touch selection opens the note dialog with the quoted text", async ({ page }) => {
    await openScriptInAnnotate(page);
    await selectWithoutMouse(page, ACTION, 0, 4);
    await selectables(page)
      .nth(ACTION)
      .evaluate((root) => {
        const box = root.getBoundingClientRect();
        const touch = new Touch({
          identifier: 1,
          target: root,
          clientX: box.x + 4,
          clientY: box.y + 4,
        });
        root.dispatchEvent(
          new TouchEvent("touchend", {
            bubbles: true,
            cancelable: true,
            changedTouches: [touch],
          }),
        );
        root.dispatchEvent(
          new PointerEvent("pointerup", {
            bubbles: true,
            pointerType: "touch",
            isPrimary: true,
            clientX: box.x + 4,
            clientY: box.y + 4,
          }),
        );
      });

    await expect(noteDialog(page)).toBeVisible();
    await expect(noteDialog(page)).toContainText("“Mara”");
  });

  test("a note is added, shown, and removed by touch", async ({ page }) => {
    await openScriptInAnnotate(page);
    await selectAnnotatable(
      page,
      { paragraph: ACTION, offset: 0 },
      { paragraph: ACTION, offset: 4 },
    );
    await expect(noteDialog(page)).toBeVisible();
    await expect(noteDialog(page)).toContainText("“Mara”");

    const box = await noteDialog(page).boundingBox();
    if (!box) throw new Error("missing dialog box");
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(PHONE_WIDTH);

    await noteBody(page).tap();
    await expect(noteBody(page)).toBeFocused();
    await page.keyboard.type("Slow this down");
    await noteDialog(page).getByRole("button", { name: "Sign and add" }).tap();
    await expect(noteDialog(page)).toBeHidden();

    await page.getByRole("button", { name: "Show right panel" }).tap();
    const card = noteCards(page).first();
    await expect(card).toBeInViewport({ ratio: 1 });
    await expect(card.locator("blockquote")).toHaveText("Mara");
    await expect(card).toContainText("Slow this down");

    await card.getByRole("button", { name: "Remove" }).tap();
    await expect(noteCards(page)).toHaveCount(0);
  });

  test("the Annotate tool strip scrolls and Highlight retitles the note dialog", async ({
    page,
  }) => {
    await openScriptInAnnotate(page);
    const toolstrip = page.locator(".toolstrip");
    await expect
      .poll(() => toolstrip.evaluate((strip) => strip.scrollWidth > strip.clientWidth))
      .toBe(true);

    const highlight = page.getByRole("button", { name: "Highlight", exact: true });
    await highlight.tap();
    await expect(highlight).toHaveAttribute("aria-pressed", "true");

    await selectAnnotatable(
      page,
      { paragraph: ACTION, offset: 0 },
      { paragraph: ACTION, offset: 4 },
    );
    await expect(noteDialog(page).getByRole("heading")).toHaveText("Add highlight note");
  });

  // #394: the disabled element-type select stays visible over the paragraph text.
  test.fixme("no element-type select covers a paragraph's text after switching to Annotate", async ({
    page,
  }) => {
    await openFreshDraft(page);
    await page.locator(".paragraph-editor").first().tap();
    await page.keyboard.type("Mara opens the door and looks back at the kitchen.");
    await expect.poll(async () => (await renderedParagraphs(page)).length).toBe(1);
    await modeTab(page, "Annotate").tap();
    await expect(selectables(page).first()).toBeVisible();

    const text = await selectables(page).first().boundingBox();
    if (!text) throw new Error("missing paragraph box");
    for (const select of await page.locator("select.element-type-select").all()) {
      if (!(await select.isVisible())) continue;
      const box = await select.boundingBox();
      if (!box) continue;
      const overlaps =
        box.x < text.x + text.width &&
        text.x < box.x + box.width &&
        box.y < text.y + text.height &&
        text.y < box.y + box.height;
      expect(overlaps).toBe(false);
    }
  });
});

// #393: a selection made from the keyboard never fires mouseup either. Keyboard selection is a
// desktop path, so this runs without touch emulation.
test.describe("Annotate mode with a keyboard", () => {
  test.use({ viewport: { width: 1280, height: 720 }, hasTouch: false, isMobile: false });

  test.fixme("a keyboard selection opens the note dialog", async ({ page }) => {
    await openScriptInAnnotate(page, "keyboard");
    await selectWithoutMouse(page, ACTION, 0, 3);
    // Chromium extends a selection in read-only text with Shift+Arrow only while nothing has focus.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("Shift+ArrowRight");
    await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe("Mara");

    await expect(noteDialog(page)).toBeVisible();
    await expect(noteDialog(page)).toContainText("“Mara”");
  });
});
