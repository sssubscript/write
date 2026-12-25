import { expect, type Page, test } from "@playwright/test";
import { openFreshDraft, typeParagraphs } from "./helpers";

// #393: the note dialog opens for any selection in the script, not only one ending in a mouseup.

const script = ["INT. LAB - NIGHT", "Maria walks to the window and stares."];
const noteDialog = (page: Page) => page.getByRole("dialog");
const selectable = (page: Page, index: number) => page.locator(".annotation-selectable").nth(index);

async function openAnnotate(page: Page) {
  await openFreshDraft(page);
  await typeParagraphs(page, script);
  await page.getByRole("tablist", { name: "Mode" }).getByRole("tab", { name: "Annotate" }).click();
  await expect(selectable(page, 1)).toHaveText(script[1]);
}

/** Selects `[start, end)` of a paragraph with the Selection API, firing no mouse event. */
const selectWithoutMouse = (page: Page, index: number, start: number, end: number) =>
  selectable(page, index).evaluate(
    (root, [from, to]) => {
      const text = root.firstChild as Node;
      const selection = window.getSelection() as Selection;
      selection.setBaseAndExtent(text, from, text, to);
    },
    [start, end],
  );

async function signNote(page: Page, body: string) {
  await noteDialog(page).getByPlaceholder("Add context for collaborators…").fill(body);
  await noteDialog(page).getByRole("button", { name: "Sign and add" }).click();
  await expect(noteDialog(page)).toBeHidden();
}

test.describe("on a touch phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("a selection made with the touch handles opens the note dialog", async ({ page }) => {
    await openAnnotate(page);
    // A long-press selects a word and drags the handles without any mouse events.
    await selectWithoutMouse(page, 1, 0, 5);
    await selectable(page, 1).dispatchEvent("touchend");

    await expect(noteDialog(page)).toBeVisible();
    await expect(noteDialog(page)).toContainText("“Maria”");
    await signNote(page, "Who is Maria?");
    await expect(page.locator(".note-card")).toContainText("Who is Maria?");
  });

  test("the dialog does not reopen for a selection it already opened for", async ({ page }) => {
    await openAnnotate(page);
    await selectWithoutMouse(page, 1, 0, 5);
    await expect(noteDialog(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(noteDialog(page)).toBeHidden();

    await selectWithoutMouse(page, 1, 0, 5);
    await page.waitForTimeout(1000);
    await expect(noteDialog(page)).toBeHidden();

    await selectWithoutMouse(page, 1, 6, 11);
    await expect(noteDialog(page)).toContainText("“walks”");
  });
});

test.describe("with the keyboard", () => {
  test("Shift+ArrowRight after a click selects text and opens the note dialog", async ({
    page,
  }) => {
    await openAnnotate(page);
    await selectable(page, 1).click({ position: { x: 1, y: 8 } });
    await page.keyboard.down("Shift");
    for (let step = 0; step < 5; step += 1) await page.keyboard.press("ArrowRight");
    // The dialog waits while Shift is still held, so the selection can keep growing.
    await page.waitForTimeout(1000);
    await expect(noteDialog(page)).toBeHidden();
    await page.keyboard.up("Shift");

    await expect(noteDialog(page)).toContainText("“Maria”");
    await signNote(page, "Keyboard note");
    await expect(page.locator(".note-card")).toContainText("Keyboard note");
  });

  test("the focused script selects from its first paragraph with Shift+End", async ({ page }) => {
    await openAnnotate(page);
    await page.locator(".page-wrap").focus();
    await page.keyboard.press("Shift+End");

    await expect(noteDialog(page)).toContainText(`“${script[0]}”`);
  });
});
