import { expect, type Page } from "@playwright/test";
import {
  expectParagraphsSaved,
  fdxDocument,
  importFdx,
  moveCaretInParagraph,
  openFreshDraft,
  paragraphs,
  renderedParagraphs,
  typeParagraphs,
} from "./helpers";
import { closeShareDialog, connection, join, share, test } from "./writers";

const HEADING = { type: "scene-heading", text: "INT. HOUSE" };
const ACTION = { type: "action", text: "Mara walks in." };

const undoButton = (page: Page) => page.getByRole("button", { name: "Undo", exact: true });
const redoButton = (page: Page) => page.getByRole("button", { name: "Redo", exact: true });
const titleInput = (page: Page) => page.getByLabel("Screenplay title");
const noteCards = (page: Page) => page.locator(".note-card");
const notesTab = (page: Page) => page.getByRole("tab", { name: /^Notes/ });
const texts = async (page: Page) => (await renderedParagraphs(page)).map(({ text }) => text);
/** Paragraph text in Annotate mode, where there is no `.paragraph-editor` to read. */
const annotateTexts = (page: Page) =>
  page.locator(".annotation-selectable").evaluateAll((roots) => roots.map((r) => r.textContent));

/** Pauses past the undo manager's 500 ms capture window so the next edit is its own undo step. */
const pause = (page: Page) => page.waitForTimeout(600);

async function switchMode(page: Page, mode: "Write" | "Annotate") {
  await page.getByRole("tablist", { name: "Mode" }).getByRole("tab", { name: mode }).click();
}

async function expectNotesCount(page: Page, count: number) {
  await expect(notesTab(page).locator("span")).toHaveText(String(count));
  await expect(noteCards(page)).toHaveCount(count);
}

/** Types the two-paragraph scene into a fresh draft and pauses so it is one finished undo step. */
async function openScene(page: Page) {
  await openFreshDraft(page);
  await typeParagraphs(page, [HEADING.text, ACTION.text]);
  await pause(page);
}

/** Adds a Comment note on the first four characters of a paragraph in Annotate mode. */
async function addComment(page: Page, paragraph: number, body: string) {
  await page.getByRole("button", { name: "Comment", exact: true }).click();
  await page
    .locator(".annotation-selectable")
    .nth(paragraph)
    .evaluate((root) => {
      const text = root.firstChild as Node;
      const range = document.createRange();
      range.setStart(text, 0);
      range.setEnd(text, 4);
      const selection = window.getSelection() as Selection;
      selection.removeAllRanges();
      selection.addRange(range);
      root.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    });
  const dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("Add context for collaborators…").fill(body);
  await dialog.getByRole("button", { name: "Sign and add" }).click();
  await expect(dialog).toBeHidden();
}

/** Clicks the end of the last paragraph, presses Cmd/Ctrl+Z, and checks nothing changed. */
async function expectShortcutUndoesNothing(page: Page) {
  const before = await renderedParagraphs(page);
  await paragraphs(page).last().locator(".paragraph-editor").click();
  await page.keyboard.press("ControlOrMeta+z");
  await pause(page);
  expect(await renderedParagraphs(page)).toEqual(before);
}

async function expectHistoryCleared(page: Page) {
  await expect(undoButton(page)).toBeDisabled();
  await expect(redoButton(page)).toBeDisabled();
  await expectShortcutUndoesNothing(page);
}

test.describe("caret after undo and redo", () => {
  test.fixme("typing after undoing typed text continues at the end of the edit (#233)", async ({
    page,
  }) => {
    await openScene(page);
    await page.keyboard.type(" Slowly.");
    await pause(page);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => texts(page)).toEqual([HEADING.text, ACTION.text]);
    await page.keyboard.type("X");

    await expectParagraphsSaved(page, [HEADING, { type: "action", text: "Mara walks in.X" }]);
  });

  test.fixme("typing after undoing Enter lands at the end of the split paragraph (#233)", async ({
    page,
  }) => {
    await openScene(page);
    await page.keyboard.press("Enter");
    await expect.poll(() => renderedParagraphs(page)).toHaveLength(3);
    await pause(page);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => texts(page)).toEqual([HEADING.text, ACTION.text]);
    await page.keyboard.type("Zed");

    await expectParagraphsSaved(page, [HEADING, { type: "action", text: "Mara walks in.Zed" }]);
  });

  test.fixme("typing after redo continues at the end of the redone paragraph (#233)", async ({
    page,
  }) => {
    await openScene(page);
    await page.keyboard.press("Enter");
    await page.keyboard.type("She sits.");
    await pause(page);
    // Enter and the typing after it are separate undo steps.
    await page.keyboard.press("ControlOrMeta+z");
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => texts(page)).toEqual([HEADING.text, ACTION.text]);
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect.poll(() => texts(page)).toEqual([HEADING.text, ACTION.text, "She sits."]);
    await page.keyboard.type(" Done.");

    await expectParagraphsSaved(page, [
      HEADING,
      ACTION,
      { type: "action", text: "She sits. Done." },
    ]);
  });

  test.fixme("typing after clicking the toolbar Undo continues in the editor (#233)", async ({
    page,
  }) => {
    await openScene(page);
    await page.keyboard.type(" Slowly.");
    await pause(page);
    await undoButton(page).click();
    await expect.poll(() => texts(page)).toEqual([HEADING.text, ACTION.text]);
    await page.keyboard.type("Q");

    await expectParagraphsSaved(page, [HEADING, { type: "action", text: "Mara walks in.Q" }]);
  });
});

test.fixme("the browser's own undo reverts the last edit like Cmd/Ctrl+Z (#234)", async ({
  page,
}) => {
  await openFreshDraft(page);
  await typeParagraphs(page, [HEADING.text]);
  await pause(page);
  await page.keyboard.type(" - DAY");
  await pause(page);
  await page.evaluate(() => document.execCommand("undo"));

  await expectParagraphsSaved(page, [HEADING]);
});

test.describe("Annotate mode", () => {
  test("the toolbar Undo reverts the last text edit, which shows in Write and persists", async ({
    page,
  }) => {
    await openScene(page);
    await page.keyboard.type(" Slowly.");
    await pause(page);
    await switchMode(page, "Annotate");
    await expect.poll(() => annotateTexts(page)).toEqual([HEADING.text, "Mara walks in. Slowly."]);

    await expect(undoButton(page)).toBeEnabled();
    await undoButton(page).click();
    await expect.poll(() => annotateTexts(page)).toEqual([HEADING.text, ACTION.text]);

    await switchMode(page, "Write");
    await expectParagraphsSaved(page, [HEADING, ACTION]);
  });

  test("Undo removes a new note and Redo brings it back", async ({ page }) => {
    await openScene(page);
    await switchMode(page, "Annotate");
    await addComment(page, 1, "Too slow?");
    await expectNotesCount(page, 1);

    await undoButton(page).click();
    await expectNotesCount(page, 0);
    await redoButton(page).click();
    await expectNotesCount(page, 1);
    await expect(noteCards(page)).toContainText("Too slow?");
    expect(await annotateTexts(page)).toEqual([HEADING.text, ACTION.text]);

    await pause(page);
    await page.reload();
    await expect(paragraphs(page).first()).toBeVisible();
    await expectNotesCount(page, 1);
  });

  test("Cmd/Ctrl+Z changes neither the text nor the notes", async ({ page }) => {
    await openScene(page);
    await page.keyboard.type(" Slowly.");
    await pause(page);
    await switchMode(page, "Annotate");
    await addComment(page, 1, "Too slow?");
    await expectNotesCount(page, 1);

    await page.locator(".annotation-selectable").nth(1).click();
    await page.keyboard.press("ControlOrMeta+z");
    await page.keyboard.press("ControlOrMeta+z");
    await pause(page);
    await expectNotesCount(page, 1);
    expect(await annotateTexts(page)).toEqual([HEADING.text, "Mara walks in. Slowly."]);

    await switchMode(page, "Write");
    await expectParagraphsSaved(page, [
      HEADING,
      { type: "action", text: "Mara walks in. Slowly." },
    ]);
  });
});

test("one Undo reverts a Delete join and one Redo joins again (#404)", async ({ page }) => {
  const rain = "Rain hammers the window.";
  await openScene(page);
  await page.keyboard.press("Enter");
  await page.keyboard.type(rain);
  await pause(page);
  const original = [HEADING.text, ACTION.text, rain];
  const joined = [HEADING.text, `${ACTION.text}${rain}`];
  await paragraphs(page).nth(1).locator(".paragraph-editor").click();
  await moveCaretInParagraph(page, "end");
  await page.keyboard.press("Delete");
  await expect.poll(() => texts(page)).toEqual(joined);
  await pause(page);

  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => texts(page)).toEqual(original);
  await pause(page);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect.poll(() => texts(page)).toEqual(joined);
  await pause(page);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => texts(page)).toEqual(original);
  await expectParagraphsSaved(page, [HEADING, ACTION, { type: "action", text: rain }]);
});

test("Undo reverts script text but never the title", async ({ page }) => {
  await openFreshDraft(page);
  const blank = await renderedParagraphs(page);
  await titleInput(page).fill("Renamed Pilot");
  await titleInput(page).press("Enter");
  await expect(titleInput(page)).toHaveValue("Renamed Pilot");
  await pause(page);
  await typeParagraphs(page, [HEADING.text]);
  await pause(page);
  await page.keyboard.type(" - DAY");
  await pause(page);

  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => texts(page)).toEqual([HEADING.text]);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => renderedParagraphs(page)).toEqual(blank);
  await expect(titleInput(page)).toHaveValue("Renamed Pilot");

  await expectParagraphsSaved(page, blank);
  await expect(titleInput(page)).toHaveValue("Renamed Pilot");
});

test("a writer's undo reverts only their own edit in a shared paragraph", async ({
  alice,
  bob,
}) => {
  await openFreshDraft(alice.page);
  await typeParagraphs(alice.page, [HEADING.text, ACTION.text]);
  const link = await share(alice.page);
  await closeShareDialog(alice.page);
  const bobPage = await join(bob, link);
  await expect(connection(alice.page)).toHaveText("2 in room");
  await expect.poll(() => texts(bobPage)).toEqual([HEADING.text, ACTION.text]);

  // Alice appends, pauses so her edit is its own undo step, then Bob appends after her.
  await paragraphs(alice.page).nth(1).locator(".paragraph-editor").click();
  await alice.page.keyboard.press("End");
  await alice.page.keyboard.type(" Alice.");
  await pause(alice.page);
  const both = [HEADING.text, "Mara walks in. Alice. Bob."];
  await expect.poll(() => texts(bobPage)).toEqual([HEADING.text, "Mara walks in. Alice."]);
  await paragraphs(bobPage).nth(1).locator(".paragraph-editor").click();
  await bobPage.keyboard.press("End");
  await bobPage.keyboard.type(" Bob.");
  await expect.poll(() => texts(alice.page)).toEqual(both);
  await expect.poll(() => texts(bobPage)).toEqual(both);

  await alice.page.keyboard.press("ControlOrMeta+z");

  const bobOnly = [HEADING.text, "Mara walks in. Bob."];
  await expect.poll(() => texts(alice.page)).toEqual(bobOnly);
  await expect.poll(() => texts(bobPage)).toEqual(bobOnly);
});

test.describe("undo history is cleared", () => {
  /** Leaves both history stacks non-empty: two undo steps, one of them undone. */
  async function buildHistory(page: Page) {
    await openScene(page);
    await page.keyboard.type(" Slowly.");
    await pause(page);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => texts(page)).toEqual([HEADING.text, ACTION.text]);
    await expect(undoButton(page)).toBeEnabled();
    await expect(redoButton(page)).toBeEnabled();
  }

  test("after a reload", async ({ page }) => {
    await buildHistory(page);
    await page.reload();
    await expect(paragraphs(page).first()).toBeVisible();
    await expect.poll(() => texts(page)).toEqual([HEADING.text, ACTION.text]);
    await expectHistoryCleared(page);
  });

  test("after Import FDX", async ({ page }) => {
    await buildHistory(page);
    await importFdx(page, "Diner.fdx", fdxDocument([{ type: "Action", text: "Joe waits." }]));
    await expect(titleInput(page)).toHaveValue("Diner");
    await expect.poll(() => texts(page)).toEqual(["Joe waits."]);
    await expectHistoryCleared(page);
  });

  test("after New script", async ({ page }) => {
    await buildHistory(page);
    await page.getByRole("button", { name: "New script", exact: true }).click();
    await page.getByLabel("Title", { exact: true }).fill("Second Draft");
    await page.getByRole("button", { name: "Create blank script" }).click();
    await expect(titleInput(page)).toHaveValue("Second Draft");
    await expect.poll(() => texts(page)).toEqual([""]);
    await expectHistoryCleared(page);
  });
});
