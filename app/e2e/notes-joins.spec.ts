import { expect, type Page, test } from "@playwright/test";
import {
  fdxDocument,
  importFdx,
  moveCaretInParagraph,
  openFreshDraft,
  paragraphs,
  renderedParagraphs,
  selectAcrossParagraphs,
  selectAnnotatable,
  writeClipboard,
} from "./helpers";

const FIRST = "Mara opens the door.";
const SECOND = "Rain hammers the window.";
const THIRD = "End.";
const JOINED = `${FIRST}${SECOND}`;

const noteCards = (page: Page) => page.locator(".note-card");
const quotes = (page: Page) => page.locator(".note-card blockquote");
const notesTab = (page: Page) => page.getByRole("tab", { name: /^Notes/ });
const titleInput = (page: Page) => page.getByLabel("Screenplay title");
const editors = (page: Page) => page.locator(".paragraph-editor[data-paragraph-id]");
const texts = async (page: Page) => (await renderedParagraphs(page)).map(({ text }) => text);
/** A paragraph's marked backdrop spans, as `{ className, text }`, skipping unmarked text. */
const marks = (page: Page, paragraph: number) =>
  paragraphs(page)
    .nth(paragraph)
    .locator(".annotation-backdrop span[class]")
    .evaluateAll((spans) =>
      spans
        .filter((span) => span.className)
        .map((span) => ({ className: span.className, text: span.textContent })),
    );

/**
 * Waits past the end of the note's undo step: `addAnnotation` leaves it open, so an edit made
 * right after adding a note would merge into the same step.
 */
const settle = (page: Page) => page.waitForTimeout(1500);

async function switchMode(page: Page, mode: "Write" | "Annotate") {
  await page.getByRole("tablist", { name: "Mode" }).getByRole("tab", { name: mode }).click();
}

async function expectNotesCount(page: Page, count: number) {
  await expect(notesTab(page).locator("span")).toHaveText(String(count));
  await expect(noteCards(page)).toHaveCount(count);
}

/** Selects `[start, end)` of a paragraph in Annotate mode and saves a note with `tool`. */
async function addNote(
  page: Page,
  tool: "Highlight" | "Strike" | "Replace" | "Comment",
  paragraph: number,
  start: number,
  end: number,
  body = `${tool} note`,
) {
  await page.getByRole("button", { name: tool, exact: true }).click();
  await selectAnnotatable(page, { paragraph, offset: start }, { paragraph, offset: end });
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  if (tool === "Replace") await dialog.getByPlaceholder("Replacement text").fill("Swap");
  await dialog.getByPlaceholder("Add context for collaborators…").fill(body);
  await dialog.getByRole("button", { name: "Sign and add" }).click();
  await expect(dialog).toBeHidden();
}

/** Imports a script, waits for it to render, and switches to Annotate mode. */
async function openScript(page: Page, title: string, script: { type: string; text: string }[]) {
  await openFreshDraft(page);
  await importFdx(page, `${title}.fdx`, fdxDocument(script));
  await expect.poll(() => renderedParagraphs(page)).toHaveLength(script.length);
  await expect(titleInput(page)).toHaveValue(title);
  await switchMode(page, "Annotate");
}

/** The three Action paragraphs, with a Highlight on `opens the door` and a Comment on `Rain`. */
async function openNotedScene(page: Page) {
  await openScript(
    page,
    "Rain",
    [FIRST, SECOND, THIRD].map((text) => ({ type: "Action", text })),
  );
  await addNote(page, "Highlight", 0, 5, 19);
  await addNote(page, "Comment", 1, 0, 4);
  await expectNotesCount(page, 2);
  await switchMode(page, "Write");
  await settle(page);
}

/** Puts the caret at the end of the first paragraph and presses Delete. */
async function deleteJoin(page: Page) {
  await editors(page).first().click();
  await moveCaretInParagraph(page, "end");
  await page.keyboard.press("Delete");
  await expect.poll(() => texts(page)).toEqual([JOINED, THIRD]);
}

/** Reloads past the edit commit debounce and waits for the script to render again. */
async function reload(page: Page, count: number) {
  await page.waitForTimeout(600);
  await page.reload();
  await expect.poll(() => renderedParagraphs(page)).toHaveLength(count);
}

/** Records every combination of paragraph texts the page renders, from now on. */
const recordStates = (page: Page) =>
  page.evaluate(() => {
    const states: string[][] = [];
    const record = () => {
      const current = Array.from(
        document.querySelectorAll(".paragraph[data-paragraph-id] .paragraph-editor"),
      ).map((editor) => editor.textContent || "");
      const last = states.at(-1);
      if (!last || last.join("\u0000") !== current.join("\u0000")) states.push(current);
    };
    record();
    new MutationObserver(record).observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
    });
    (window as unknown as { recordedStates: string[][] }).recordedStates = states;
  });

const recordedStates = (page: Page) =>
  page.evaluate(() => (window as unknown as { recordedStates: string[][] }).recordedStates);

test.describe("notes across paragraph joins", () => {
  test("Delete-join keeps the second paragraph's notes (#403)", async ({ page }) => {
    await openNotedScene(page);

    await deleteJoin(page);

    await expectNotesCount(page, 2);
    await expect(quotes(page)).toHaveText(["Rain", "opens the door"]);
    expect(await marks(page, 0)).toEqual([
      { className: "annotation-highlight", text: "opens the door" },
      { className: "annotation-comment", text: "Rain" },
    ]);

    await reload(page, 2);
    expect(await texts(page)).toEqual([JOINED, THIRD]);
    await expectNotesCount(page, 2);
    expect(await marks(page, 0)).toEqual([
      { className: "annotation-highlight", text: "opens the door" },
      { className: "annotation-comment", text: "Rain" },
    ]);
  });

  test("replacing a selection across paragraphs shrinks the end paragraph's note (#403)", async ({
    page,
  }) => {
    await openNotedScene(page);

    // From the `.` ending the first paragraph through `Ra` of the second.
    await selectAcrossParagraphs(page, [0, FIRST.length - 1], [1, 2]);
    await page.keyboard.type("X");

    const joined = `${FIRST.slice(0, -1)}X${SECOND.slice(2)}`;
    await expect.poll(() => texts(page)).toEqual([joined, THIRD]);
    await expectNotesCount(page, 2);
    await expect(quotes(page)).toContainText(["in"]);
    expect(await marks(page, 0)).toContainEqual({ className: "annotation-comment", text: "in" });
  });

  test("a Delete-join is one undo step and one redo step (#404)", async ({ page }) => {
    await openNotedScene(page);
    await deleteJoin(page);
    await settle(page);
    await recordStates(page);

    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => texts(page)).toEqual([FIRST, SECOND, THIRD]);
    await expectNotesCount(page, 2);
    expect(await marks(page, 1)).toEqual([{ className: "annotation-comment", text: "Rain" }]);
    await settle(page);
    expect(await texts(page)).toEqual([FIRST, SECOND, THIRD]);

    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect.poll(() => texts(page)).toEqual([JOINED, THIRD]);
    await settle(page);
    expect(await texts(page)).toEqual([JOINED, THIRD]);

    for (const state of await recordedStates(page)) {
      expect(state.join("\n")).toContain(SECOND);
    }
  });
});

test("Enter inside a highlight splits its quote, Undo restores it, and the split survives reload", async ({
  page,
}) => {
  await openNotedScene(page);
  const original = await quotes(page).allTextContents();
  const split = `${FIRST.slice(0, 10)}\n${FIRST.slice(10)}`;
  const splitQuote = "opens\n the door";
  const expectSplit = async () => {
    await expect.poll(() => texts(page)).toEqual([split, SECOND, THIRD]);
    await expect.poll(() => quotes(page).allTextContents()).toContain(splitQuote);
    expect(await marks(page, 0)).toEqual([{ className: "annotation-highlight", text: splitQuote }]);
  };

  // Between `opens` and ` the door`.
  await selectAcrossParagraphs(page, [0, 10], [0, 10]);
  await page.keyboard.press("Enter");
  await expectSplit();
  await settle(page);

  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => texts(page)).toEqual([FIRST, SECOND, THIRD]);
  await expect.poll(() => quotes(page).allTextContents()).toEqual(original);
  await settle(page);

  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expectSplit();

  await reload(page, 3);
  await expectSplit();
});

test.describe("edits that run past a note's end (#418)", () => {
  test.use({ permissions: ["clipboard-read", "clipboard-write"] });

  /** Checks the Highlight and Comment quotes and marks now and after a reload. */
  async function expectNotes(
    page: Page,
    expected: string[],
    highlight: string,
    comment?: { paragraph: number; text: string },
  ) {
    for (const reloaded of [false, true]) {
      if (reloaded) await reload(page, expected.length);
      await expect.poll(() => texts(page)).toEqual(expected);
      await expectNotesCount(page, comment ? 2 : 1);
      await expect.poll(() => quotes(page).allTextContents()).toContain(highlight);
      // Marks follow the stored notes once the edit commits, after a short pause.
      await expect
        .poll(() => marks(page, 0))
        .toContainEqual({ className: "annotation-highlight", text: highlight });
      if (comment) {
        await expect
          .poll(() => marks(page, comment.paragraph))
          .toContainEqual({
            className: "annotation-comment",
            text: comment.text,
          });
      }
    }
  }

  test("pasting longer text over a note's end does not stretch the note", async ({ page }) => {
    await openNotedScene(page);
    await writeClipboard(page, { "text/plain": "window, slowly." });
    // `door.`
    await selectAcrossParagraphs(page, [0, 15], [0, FIRST.length]);
    await page.keyboard.press("ControlOrMeta+v");

    await expectNotes(page, ["Mara opens the window, slowly.", SECOND, THIRD], "opens the ", {
      paragraph: 1,
      text: "Rain",
    });
  });

  test("typing shorter text over a note's end keeps the note's surviving text", async ({
    page,
  }) => {
    await openNotedScene(page);
    // From after `Ra` to the end of the second paragraph.
    await selectAcrossParagraphs(page, [1, 2], [1, SECOND.length]);
    await page.keyboard.type("Z");

    await expectNotes(page, [FIRST, "RaZ", THIRD], "opens the door", {
      paragraph: 1,
      text: "Ra",
    });
  });

  test("Cut across paragraphs from inside a note keeps only the note's own text", async ({
    page,
  }) => {
    await openNotedScene(page);
    // From after `Mara opens ` to after `Rain hamme`.
    await selectAcrossParagraphs(page, [0, 11], [1, 10]);
    await page.keyboard.press("ControlOrMeta+x");

    await expectNotes(page, ["Mara opens rs the window.", THIRD], "opens ");
  });

  test("pasting several elements inside a note does not mark the pasted text", async ({ page }) => {
    await openNotedScene(page);
    const pasted = [SECOND, THIRD];
    await writeClipboard(page, {
      "text/html": pasted
        .map((text) => `<div data-screenplay-type="action">${text}</div>`)
        .join(""),
      "text/plain": pasted.join("\n\n"),
    });
    // `Mara opens |the door.`
    await selectAcrossParagraphs(page, [0, 11], [0, 11]);
    await page.keyboard.press("ControlOrMeta+v");

    await expectNotes(
      page,
      [`Mara opens ${SECOND}`, `${THIRD}the door.`, SECOND, THIRD],
      "opens ",
      { paragraph: 2, text: "Rain" },
    );
  });
});
