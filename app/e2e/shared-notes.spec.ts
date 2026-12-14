import { expect, type Page } from "@playwright/test";
import { openFreshDraft, paragraphs, selectAnnotatable, typeParagraphs } from "./helpers";
import { closeShareDialog, connection, join, share, test, type Writer } from "./writers";

const HEADING = 0;
const ACTION = 1;
const PILOT = ["INT. LIGHTHOUSE - NIGHT", "Mara climbs the stairs."];

const noteCards = (page: Page) => page.locator(".provenance-feed .note-card");
const notesTab = (page: Page) => page.getByRole("tab", { name: /^Notes/ });
const noteDialog = (page: Page) => page.getByRole("dialog");
const editors = (page: Page) => page.locator(".paragraph-editor[data-paragraph-id]");
const titleInput = (page: Page) => page.getByLabel("Screenplay title");
const selectable = (page: Page, paragraph: number) =>
  page.locator(".annotation-selectable").nth(paragraph);
const backdropSpans = (page: Page, paragraph: number) =>
  paragraphs(page).nth(paragraph).locator(".annotation-backdrop span");

async function expectNotesCount(page: Page, count: number) {
  await expect(notesTab(page).locator("span")).toHaveText(String(count));
  await expect(noteCards(page)).toHaveCount(count);
}

async function switchMode(page: Page, mode: "Write" | "Annotate") {
  await page.getByRole("tablist", { name: "Mode" }).getByRole("tab", { name: mode }).click();
}

async function rename(page: Page, name: string) {
  const input = page.getByLabel("Local device username");
  await input.fill(name);
  await input.blur();
}

/** Selects text in one paragraph in Annotate mode and saves a note with the given tool. */
async function addNote(
  page: Page,
  tool: string,
  paragraph: number,
  start: number,
  end: number,
  body: string,
) {
  await page.getByRole("button", { name: tool, exact: true }).click();
  await selectAnnotatable(page, { paragraph, offset: start }, { paragraph, offset: end });
  await expect(noteDialog(page)).toBeVisible();
  await noteDialog(page).getByPlaceholder("Add context for collaborators…").fill(body);
  await noteDialog(page).getByRole("button", { name: "Sign and add" }).click();
  await expect(noteDialog(page)).toBeHidden();
}

/** Puts the caret in a Write-mode paragraph at `offset`. */
async function placeCaret(page: Page, paragraph: number, offset: number) {
  await editors(page).nth(paragraph).focus();
  await editors(page)
    .nth(paragraph)
    .evaluate((element, at) => {
      const range = document.createRange();
      range.setStart(element.firstChild || element, at);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
    }, offset);
}

/** Commits the edited paragraph by moving focus away. */
const commitEdit = (page: Page) => titleInput(page).focus();

/** Alice ("Alice") shares the pilot and Bob ("Bob") joins it; both end in Annotate mode. */
async function sharedPilot(alice: Writer, bob: Writer) {
  await openFreshDraft(alice.page);
  await rename(alice.page, "Alice");
  await typeParagraphs(alice.page, PILOT);
  const link = await share(alice.page);
  await closeShareDialog(alice.page);

  await openFreshDraft(bob.page);
  await rename(bob.page, "Bob");
  const bobPage = await join(bob, link);
  await expect(connection(alice.page)).toHaveText("2 in room");
  await expect(connection(bobPage)).toHaveText("2 in room");
  await expect(editors(bobPage).nth(ACTION)).toHaveText(PILOT[ACTION]);

  await switchMode(alice.page, "Annotate");
  await switchMode(bobPage, "Annotate");
  return bobPage;
}

/** Each writer's view of the cards as `{ author, kind, quote, canRemove }`, newest first. */
const cards = (page: Page) =>
  noteCards(page).evaluateAll((elements) =>
    elements.map((card) => ({
      author: card.querySelector(".note-head strong")?.textContent,
      kind: card.querySelector(".note-head small")?.textContent,
      quote: card.querySelector("blockquote")?.textContent,
      canRemove: card.querySelector(".note-remove") !== null,
    })),
  );

test("a note syncs to the other writer and its author's Remove removes it on both", async ({
  alice,
  bob,
}) => {
  const bobPage = await sharedPilot(alice, bob);

  await addNote(alice.page, "Strike", ACTION, 0, 4, "Rename her");
  for (const [page, canRemove] of [
    [alice.page, true],
    [bobPage, false],
  ] as const) {
    await expectNotesCount(page, 1);
    expect(await cards(page)).toEqual([
      { author: "Alice", kind: "strikethrough · signed", quote: "Mara", canRemove },
    ]);
    await expect(noteCards(page).first()).toContainText("Rename her");
    await expect(
      paragraphs(page).nth(ACTION).locator(".annotation-backdrop .annotation-strikethrough"),
    ).toHaveText("Mara");
  }

  await noteCards(alice.page).getByRole("button", { name: "Remove" }).click();
  await expectNotesCount(alice.page, 0);
  await expectNotesCount(bobPage, 0);
  await expect(paragraphs(bobPage).nth(ACTION).locator(".annotation-backdrop")).toHaveCount(0);
});

test.fixme("a note keeps its author after a collaborator edits its paragraph (#285)", async ({
  alice,
  bob,
}) => {
  const bobPage = await sharedPilot(alice, bob);
  await addNote(bobPage, "Comment", ACTION, 0, 3, "bob's note");
  await expectNotesCount(alice.page, 1);

  await switchMode(alice.page, "Write");
  await placeCaret(alice.page, ACTION, 0);
  await alice.page.keyboard.type("Then ");
  await commitEdit(alice.page);
  await expect(selectable(bobPage, ACTION)).toHaveText(`Then ${PILOT[ACTION]}`);

  for (const [page, canRemove] of [
    [bobPage, true],
    [alice.page, false],
  ] as const) {
    await expect
      .poll(() => cards(page))
      .toEqual([{ author: "Bob", kind: "comment · signed", quote: "Mar", canRemove }]);
  }
});

test("concurrent edits in two noted paragraphs keep exactly two notes (#286)", async ({
  alice,
  bob,
}) => {
  const bobPage = await sharedPilot(alice, bob);
  await addNote(alice.page, "Highlight", HEADING, 0, 3, "Alice's note");
  await addNote(bobPage, "Highlight", ACTION, 0, 4, "Bob's note");
  await expectNotesCount(alice.page, 2);
  await expectNotesCount(bobPage, 2);

  await switchMode(alice.page, "Write");
  await switchMode(bobPage, "Write");
  // Typing at the start of each paragraph moves its note, within one commit delay of each other.
  await placeCaret(alice.page, HEADING, 0);
  await placeCaret(bobPage, ACTION, 0);
  await Promise.all([alice.page.keyboard.type("A"), bobPage.keyboard.type("B")]);
  await Promise.all([commitEdit(alice.page), commitEdit(bobPage)]);
  await expect(editors(alice.page).nth(ACTION)).toHaveText(`B${PILOT[ACTION]}`);
  await expect(editors(bobPage).nth(HEADING)).toHaveText(`A${PILOT[HEADING]}`);

  for (const page of [alice.page, bobPage]) {
    await expectNotesCount(page, 2);
    await page.waitForTimeout(1000);
    await expectNotesCount(page, 2);
  }
  for (const page of [alice.page, bobPage]) {
    await page.reload();
    await expect(editors(page).nth(ACTION)).toBeVisible();
    await expectNotesCount(page, 2);
  }
});

test("concurrent edits in the same noted paragraph keep one note on the merged text (#294)", async ({
  alice,
  bob,
}) => {
  const bobPage = await sharedPilot(alice, bob);
  await addNote(alice.page, "Highlight", ACTION, 0, 3, "Name check");
  await expectNotesCount(bobPage, 1);

  await switchMode(alice.page, "Write");
  await switchMode(bobPage, "Write");
  // Both type at the start of the noted paragraph within one commit delay of each other.
  await placeCaret(alice.page, ACTION, 0);
  await placeCaret(bobPage, ACTION, 0);
  await Promise.all([alice.page.keyboard.type("A"), bobPage.keyboard.type("B")]);
  await Promise.all([commitEdit(alice.page), commitEdit(bobPage)]);
  const merged = new RegExp(`^(AB|BA)${PILOT[ACTION]}$`);
  await expect(editors(alice.page).nth(ACTION)).toHaveText(merged);
  await expect(editors(bobPage).nth(ACTION)).toHaveText(merged);

  const expectOneNoteOnMar = async (page: Page) => {
    await expectNotesCount(page, 1);
    await expect(noteCards(page).locator("blockquote")).toHaveText(["Mar"]);
    await expect(backdropSpans(page, ACTION).and(page.locator(".annotation-highlight"))).toHaveText(
      ["Mar"],
    );
  };
  for (const page of [alice.page, bobPage]) {
    await expectOneNoteOnMar(page);
    await page.waitForTimeout(1000);
    await expectOneNoteOnMar(page);
  }
  for (const page of [alice.page, bobPage]) {
    await page.reload();
    await expect(editors(page).nth(ACTION)).toHaveText(merged);
    await expectOneNoteOnMar(page);
  }
});

test("a selection from inside a highlight to past its end notes the selected text", async ({
  alice,
}) => {
  await openFreshDraft(alice.page);
  await typeParagraphs(alice.page, PILOT);
  await switchMode(alice.page, "Annotate");
  await addNote(alice.page, "Highlight", ACTION, 0, 4, "Name check");

  // "Ma|ra climbs| the stairs." — starts inside the highlighted "Mara".
  await addNote(alice.page, "Comment", ACTION, 2, 11, "Slower");

  await expectNotesCount(alice.page, 2);
  await expect(noteCards(alice.page).locator("blockquote")).toHaveText(["ra climbs", "Mara"]);
  const segments = await backdropSpans(alice.page, ACTION).evaluateAll((spans) =>
    spans.map((span) => ({ text: span.textContent, kinds: span.className })),
  );
  expect(segments).toEqual([
    { text: "Ma", kinds: "annotation-highlight" },
    {
      text: "ra",
      kinds: expect.stringMatching(/^(?=.*annotation-highlight)(?=.*annotation-comment)/),
    },
    { text: " climbs", kinds: "annotation-comment" },
    { text: " the stairs.", kinds: "" },
  ]);
});

test("typing before a highlight keeps the backdrop on the highlighted word", async ({ alice }) => {
  const page = alice.page;
  await openFreshDraft(page);
  await typeParagraphs(page, PILOT);
  await switchMode(page, "Annotate");
  await addNote(page, "Highlight", ACTION, 0, 4, "Name check");
  await switchMode(page, "Write");
  const highlight = paragraphs(page).nth(ACTION).locator(".annotation-highlight");

  /** Horizontal offset of the highlight from where "Mara" is drawn in the editor. */
  const drift = () =>
    page.evaluate(() => {
      const paragraph = document.querySelectorAll<HTMLElement>(".paragraph[data-paragraph-id]")[1];
      const editor = paragraph.querySelector(".paragraph-editor")!;
      const text = editor.firstChild!;
      const start = text.textContent!.indexOf("Mara");
      const range = document.createRange();
      range.setStart(text, start);
      range.setEnd(text, start + 4);
      const word = range.getBoundingClientRect();
      const mark = paragraph.querySelector(".annotation-highlight")!.getBoundingClientRect();
      return Math.max(Math.abs(word.left - mark.left), Math.abs(word.width - mark.width));
    });

  expect(await drift()).toBeLessThan(1);
  await placeCaret(page, ACTION, 0);
  await page.keyboard.type("Old ");
  // Before the 400 ms commit.
  await expect(highlight).toHaveText("Mara");
  expect(await drift()).toBeLessThan(1);

  await page.waitForTimeout(600);
  await expect(highlight).toHaveText("Mara");
  await expect(backdropSpans(page, ACTION).first()).toHaveText("Old ");
  expect(await drift()).toBeLessThan(1);

  await commitEdit(page);
  await expect(highlight).toHaveText("Mara");
  expect(await drift()).toBeLessThan(1);
});
