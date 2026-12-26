import { expect, type Page, test } from "@playwright/test";
import {
  fdxDocument,
  importFdx,
  openFreshDraft,
  paragraphs,
  renderedParagraphs,
  selectAcrossParagraphs,
  selectAnnotatable,
} from "./helpers";

// Paragraph indexes in the imported script.
const HEADING = 0;
const ACTION = 1;
const CHARACTER = 2;
const DIALOGUE = 3;

const script = [
  { type: "Scene Heading", text: "INT. KITCHEN - NIGHT" },
  { type: "Action", text: "Mara opens the door." },
  { type: "Character", text: "MARA" },
  { type: "Dialogue", text: "We need to go." },
];

const noteCards = (page: Page) => page.locator(".note-card");
const notesTab = (page: Page) => page.getByRole("tab", { name: /^Notes/ });
const titleInput = (page: Page) => page.getByLabel("Screenplay title");
const noteDialog = (page: Page) => page.getByRole("dialog");
const editors = (page: Page) => page.locator(".paragraph-editor[data-paragraph-id]");

async function expectNotesCount(page: Page, count: number) {
  await expect(notesTab(page).locator("span")).toHaveText(String(count));
  await expect(noteCards(page)).toHaveCount(count);
}

async function switchMode(page: Page, mode: "Write" | "Annotate") {
  await page.getByRole("tablist", { name: "Mode" }).getByRole("tab", { name: mode }).click();
}

const selectInParagraph = (page: Page, paragraph: number, start: number, end: number) =>
  selectAnnotatable(page, { paragraph, offset: start }, { paragraph, offset: end });

/** Selects text in a paragraph and saves a note with the current tool. */
async function addNote(
  page: Page,
  paragraph: number,
  start: number,
  end: number,
  body: string,
  replacement?: string,
) {
  await selectInParagraph(page, paragraph, start, end);
  await expect(noteDialog(page)).toBeVisible();
  if (replacement !== undefined) {
    await noteDialog(page).getByPlaceholder("Replacement text").fill(replacement);
  }
  await noteDialog(page).getByPlaceholder("Add context for collaborators…").fill(body);
  await noteDialog(page).getByRole("button", { name: "Sign and add" }).click();
  await expect(noteDialog(page)).toBeHidden();
}

/** Focuses a Write-mode paragraph and puts the caret (or a selection) at the given offsets. */
async function placeCaret(page: Page, paragraph: number, start: number, end = start) {
  await editors(page).nth(paragraph).focus();
  await editors(page)
    .nth(paragraph)
    .evaluate(
      (element, [from, to]) => {
        const text = element.firstChild || element;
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

/** Commits the edited paragraph by moving focus away, without waiting on the paragraph itself. */
const commitEdit = (page: Page) => titleInput(page).focus();

/** Reloads the page, which reopens the imported script as the last one opened. */
async function reloadScript(page: Page) {
  await page.reload();
  await expect(titleInput(page)).toHaveValue("Kitchen");
  await expect.poll(() => renderedParagraphs(page)).toHaveLength(script.length);
}

const backdropSpan = (page: Page, paragraph: number, kind: string) =>
  paragraphs(page).nth(paragraph).locator(`.annotation-backdrop .annotation-${kind}`);

test.beforeEach(async ({ page }) => {
  await openFreshDraft(page);
  await importFdx(page, "Kitchen.fdx", fdxDocument(script));
  await expect.poll(() => renderedParagraphs(page)).toHaveLength(script.length);
  await expect(titleInput(page)).toHaveValue("Kitchen");
  await switchMode(page, "Annotate");
  await expectNotesCount(page, 0);
});

for (const { tool, kind, replacement } of [
  { tool: "Highlight", kind: "highlight" },
  { tool: "Strike", kind: "strikethrough" },
  { tool: "Replace", kind: "replace", replacement: "Maya" },
  { tool: "Comment", kind: "comment" },
]) {
  test(`${tool} creates one signed note on the selected text`, async ({ page }) => {
    await page.getByRole("button", { name: tool, exact: true }).click();
    await expect(page.getByRole("button", { name: tool, exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await addNote(page, ACTION, 0, 4, `${tool} body`, replacement);

    await expectNotesCount(page, 1);
    const card = noteCards(page).first();
    await expect(card.locator("small")).toHaveText(`${kind} · signed`);
    await expect(card.locator("blockquote")).toHaveText("Mara");
    await expect(card).toContainText(`${tool} body`);
    if (replacement) await expect(card.locator(".replacement")).toHaveText(`→ ${replacement}`);
    else await expect(card.locator(".replacement")).toHaveCount(0);
    await expect(backdropSpan(page, ACTION, kind)).toHaveText("Mara");
    await expect(paragraphs(page).nth(ACTION).locator(".signed-mark")).toHaveText("✦");
    await expect(paragraphs(page).nth(HEADING).locator(".signed-mark")).toHaveCount(0);
  });
}

test("Replace saves with an empty replacement and note, showing only the quote", async ({
  page,
}) => {
  // Current behavior; the issue leaves validating this to the maintainer.
  await page.getByRole("button", { name: "Replace", exact: true }).click();
  await addNote(page, ACTION, 0, 4, "", "");

  await expectNotesCount(page, 1);
  const card = noteCards(page).first();
  await expect(card.locator("blockquote")).toHaveText("Mara");
  await expect(card.locator(".replacement")).toHaveCount(0);
  await expect(card.locator("p")).toHaveCount(0);
});

test("a selection across paragraphs creates one note per paragraph", async ({ page }) => {
  await page.getByRole("button", { name: "Comment", exact: true }).click();
  await selectAnnotatable(
    page,
    { paragraph: CHARACTER, offset: 0 },
    { paragraph: DIALOGUE, offset: 7 },
  );

  await expect(noteDialog(page)).toBeVisible();
  await expect(noteDialog(page).getByText("“MARA We need”")).toBeVisible();
  await noteDialog(page).getByPlaceholder("Add context for collaborators…").fill("Tighten this");
  await noteDialog(page).getByRole("button", { name: "Sign and add" }).click();

  await expectNotesCount(page, 2);
  await expect(noteCards(page).locator("blockquote")).toHaveText(["We need", "MARA"]);
  for (const card of await noteCards(page).all()) {
    await expect(card).toContainText("Tighten this");
    await expect(card.getByRole("button", { name: "Remove" })).toBeVisible();
  }
  await expect(backdropSpan(page, CHARACTER, "comment")).toHaveText("MARA");
  await expect(backdropSpan(page, DIALOGUE, "comment")).toHaveText("We need");
});

test.describe("note dialog keys", () => {
  test("Enter saves the note", async ({ page }) => {
    await selectInParagraph(page, ACTION, 0, 4);
    await page.keyboard.type("Saved with Enter");
    await page.keyboard.press("Enter");

    await expect(noteDialog(page)).toBeHidden();
    await expectNotesCount(page, 1);
    await expect(noteCards(page).first()).toContainText("Saved with Enter");
  });

  test("Shift+Enter adds a newline to the note", async ({ page }) => {
    await selectInParagraph(page, ACTION, 0, 4);
    const note = noteDialog(page).getByPlaceholder("Add context for collaborators…");
    await page.keyboard.type("line one");
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type("line two");
    await expect(noteDialog(page)).toBeVisible();
    await expect(note).toHaveValue("line one\nline two");
    await page.keyboard.press("Enter");

    await expectNotesCount(page, 1);
    expect(await noteCards(page).first().locator("p").last().textContent()).toBe(
      "line one\nline two",
    );
  });

  test("Escape closes without creating a note", async ({ page }) => {
    await selectInParagraph(page, ACTION, 0, 4);
    await page.keyboard.type("Discard me");
    await page.keyboard.press("Escape");

    await expect(noteDialog(page)).toBeHidden();
    await expectNotesCount(page, 0);
  });

  test("Cancel closes without creating a note", async ({ page }) => {
    await selectInParagraph(page, ACTION, 0, 4);
    await page.keyboard.type("Discard me");
    await noteDialog(page).getByRole("button", { name: "Cancel" }).click();

    await expect(noteDialog(page)).toBeHidden();
    await expectNotesCount(page, 0);
  });
});

test.describe("notes follow edits", () => {
  test.beforeEach(async ({ page }) => {
    await page.getByRole("button", { name: "Highlight", exact: true }).click();
  });

  test("typing before a highlight shifts it", async ({ page }) => {
    await addNote(page, ACTION, 0, 4, "Name check");
    await switchMode(page, "Write");

    await placeCaret(page, ACTION, 0);
    await page.keyboard.type("Old ");
    await commitEdit(page);

    await expect(editors(page).nth(ACTION)).toHaveText("Old Mara opens the door.");
    await expect(noteCards(page).first().locator("blockquote")).toHaveText("Mara");
    await expect(backdropSpan(page, ACTION, "highlight")).toHaveText("Mara");
    await expect(
      paragraphs(page).nth(ACTION).locator(".annotation-backdrop span").first(),
    ).toHaveText("Old ");
  });

  test("deleting inside a highlight shrinks its quote", async ({ page }) => {
    await addNote(page, CHARACTER, 0, 4, "Name check");
    await switchMode(page, "Write");

    await placeCaret(page, CHARACTER, 3);
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Backspace");
    await commitEdit(page);

    await expect(editors(page).nth(CHARACTER)).toHaveText("MA");
    await expect(noteCards(page).first().locator("blockquote")).toHaveText("MA");
    await expect(backdropSpan(page, CHARACTER, "highlight")).toHaveText("MA");
  });

  test("deleting all of the highlighted text removes the note", async ({ page }) => {
    await addNote(page, ACTION, 0, 4, "Name check");
    await expectNotesCount(page, 1);
    await switchMode(page, "Write");

    await placeCaret(page, ACTION, 0, 4);
    await page.keyboard.press("Backspace");
    await commitEdit(page);

    await expect(editors(page).nth(ACTION)).toHaveText(" opens the door.");
    await expectNotesCount(page, 0);
    await expect(paragraphs(page).nth(ACTION).locator(".annotation-backdrop")).toHaveCount(0);
    await expect(paragraphs(page).nth(ACTION).locator(".signed-mark")).toHaveCount(0);
  });
});

test.describe("notes follow joined paragraphs (#403)", () => {
  test.beforeEach(async ({ page }) => {
    await page.getByRole("button", { name: "Highlight", exact: true }).click();
    await addNote(page, ACTION, 0, 4, "Name check");
    await expectNotesCount(page, 1);
    await switchMode(page, "Write");
  });

  test("Delete at a paragraph's end moves the next paragraph's notes with its text", async ({
    page,
  }) => {
    await placeCaret(page, HEADING, script[HEADING].text.length);
    await page.keyboard.press("Delete");
    await commitEdit(page);

    await expect(editors(page)).toHaveCount(script.length - 1);
    await expect(editors(page).nth(HEADING)).toHaveText("INT. KITCHEN - NIGHTMara opens the door.");
    await expectNotesCount(page, 1);
    await expect(noteCards(page).first().locator("blockquote")).toHaveText("Mara");
    await expect(backdropSpan(page, HEADING, "highlight")).toHaveText("Mara");

    await page.reload();
    await expect(titleInput(page)).toHaveValue("Kitchen");
    await expect.poll(() => renderedParagraphs(page)).toHaveLength(script.length - 1);
    await expectNotesCount(page, 1);
    await expect(backdropSpan(page, HEADING, "highlight")).toHaveText("Mara");
  });

  test("typing over a selection across paragraphs keeps the notes on the surviving text", async ({
    page,
  }) => {
    await selectAcrossParagraphs(page, [HEADING, 19], [ACTION, 2]);
    await page.keyboard.type("X");
    await commitEdit(page);

    await expect(editors(page).nth(HEADING)).toHaveText("INT. KITCHEN - NIGHXra opens the door.");
    await expectNotesCount(page, 1);
    await expect(noteCards(page).first().locator("blockquote")).toHaveText("ra");
    await expect(backdropSpan(page, HEADING, "highlight")).toHaveText("ra");
  });
});

test("Hide notes and Show notes toggle the backdrop without changing the count", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Highlight", exact: true }).click();
  await addNote(page, ACTION, 0, 4, "Name check");
  await switchMode(page, "Write");
  await expect(backdropSpan(page, ACTION, "highlight")).toHaveText("Mara");

  await page.getByRole("button", { name: "Hide notes" }).click();
  await expect(page.locator(".annotation-backdrop")).toHaveCount(0);
  await expect(page.locator(".signed-mark")).toHaveCount(0);
  await expectNotesCount(page, 1);

  await page.getByRole("button", { name: "Show notes" }).click();
  await expect(backdropSpan(page, ACTION, "highlight")).toHaveText("Mara");
  await expectNotesCount(page, 1);
});

test("notes survive a reload", async ({ page }) => {
  await page.getByRole("button", { name: "Highlight", exact: true }).click();
  await addNote(page, ACTION, 0, 4, "Name check");
  await page.getByRole("button", { name: "Replace", exact: true }).click();
  await addNote(page, DIALOGUE, 0, 7, "Shorter", "Go");
  await expectNotesCount(page, 2);

  await reloadScript(page);

  await expectNotesCount(page, 2);
  await expect(noteCards(page).locator("blockquote")).toHaveText(["We need", "Mara"]);
  await expect(noteCards(page).first().locator(".replacement")).toHaveText("→ Go");
  await expect(backdropSpan(page, ACTION, "highlight")).toHaveText("Mara");
  await expect(backdropSpan(page, DIALOGUE, "replace")).toHaveText("We need");
});

test.describe("regressions", () => {
  test.beforeEach(async ({ page }) => {
    await page.getByRole("button", { name: "Highlight", exact: true }).click();
  });

  test.fixme("Backspace at the start of an annotated paragraph keeps typed text (#53)", async ({
    page,
  }) => {
    await addNote(page, ACTION, 0, 4, "Name check");
    await switchMode(page, "Write");

    await placeCaret(page, ACTION, 0);
    await page.keyboard.press("Backspace");
    await page.keyboard.type("Then ");
    await commitEdit(page);
    await expect(editors(page)).toHaveCount(script.length);

    await reloadScript(page);
    await switchMode(page, "Write");
    await expect(editors(page)).toHaveCount(script.length);
    await expect(editors(page).nth(ACTION)).toHaveText("Then Mara opens the door.");
  });

  test.fixme("deleting a paragraph removes its notes (#54)", async ({ page }) => {
    await addNote(page, ACTION, 0, 4, "Name check");
    await expectNotesCount(page, 1);
    await switchMode(page, "Write");

    await placeCaret(page, ACTION, 0, script[ACTION].text.length);
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Backspace");
    await commitEdit(page);

    await expect(editors(page)).toHaveCount(script.length - 1);
    await expectNotesCount(page, 0);
  });

  test.fixme("Backspace in an empty paragraph puts the caret at the end of the previous one (#55)", async ({
    page,
  }) => {
    await switchMode(page, "Write");
    await placeCaret(page, ACTION, script[ACTION].text.length);
    await page.keyboard.press("Enter");
    await expect(editors(page)).toHaveCount(script.length + 1);

    await page.keyboard.press("Backspace");
    await expect(editors(page)).toHaveCount(script.length);
    await page.keyboard.type("!");
    await commitEdit(page);

    await expect(editors(page).nth(ACTION)).toHaveText("Mara opens the door.!");
  });

  test.fixme("H, S, R, and C select the annotation tools (#56)", async ({ page }) => {
    for (const { key, tool } of [
      { key: "s", tool: "Strike" },
      { key: "r", tool: "Replace" },
      { key: "c", tool: "Comment" },
      { key: "h", tool: "Highlight" },
    ]) {
      await page.keyboard.press(key);
      await expect(page.getByRole("button", { name: tool, exact: true })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
    }
  });
});
