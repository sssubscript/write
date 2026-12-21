import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import {
  addNote,
  dragScene,
  fdxDocument,
  importFdx,
  moveCaretInParagraph,
  paragraphs,
  renderedParagraphs,
  selectAcrossParagraphs,
} from "./helpers";
import {
  editFromPreview,
  editors,
  historyTab,
  openDraftWithHistory,
  savedLabels,
  saveWithShortcut,
  typeInParagraph,
} from "./history";

/**
 * Two tabs of one browser share the script's local storage but don't sync live: each edits the
 * snapshot it opened, and the edits merge when a tab reloads.
 */

const title = (page: Page) => page.getByLabel("Screenplay title");
const texts = async (page: Page) => (await renderedParagraphs(page)).map(({ text }) => text);
const scenesNav = (page: Page) => page.getByRole("navigation", { name: "Scenes" });
const sceneButton = (page: Page, heading: string) =>
  scenesNav(page).getByRole("button").filter({ hasText: heading });
const notesTab = (page: Page) => page.getByRole("tab", { name: /^Notes/ });
const noteCards = (page: Page) => page.locator(".note-card");

// Each test loads two tabs and reloads both, which can pass the default timeout on a busy runner.
test.beforeEach(() => test.slow());

/** Waits out the 400 ms edit commit debounce so the edit is saved to this device. */
const settle = (page: Page) => page.waitForTimeout(800);

/** Imports a one-script FDX into the first tab and opens the same script in a second tab. */
async function openTwoTabs(page: Page, context: BrowserContext, lines: [string, string][]) {
  await openDraftWithHistory(page);
  await importFdx(page, "Two Tabs.fdx", fdxDocument(lines.map(([type, text]) => ({ type, text }))));
  await expect(title(page)).toHaveValue("Two Tabs");
  await expect.poll(() => texts(page)).toEqual(lines.map(([, text]) => text));
  await settle(page);
  return openSecondTab(page, context);
}

/** Opens the script `page` has open in a new tab of the same browser. */
async function openSecondTab(page: Page, context: BrowserContext) {
  const second = await context.newPage();
  await second.clock.install();
  await second.goto("/");
  await expect(paragraphs(second).first()).toBeVisible();
  await expect(title(second)).toHaveValue(await title(page).inputValue());
  await expect.poll(() => texts(second)).toEqual(await texts(page));
  await historyTab(second).click();
  return second;
}

async function reloadBoth(...tabs: Page[]) {
  for (const tab of tabs) {
    await tab.reload();
    await expect(paragraphs(tab).first()).toBeVisible();
  }
}

/** Adds a paragraph after `index` and types into it. */
async function addParagraphAfter(page: Page, index: number, text: string) {
  await editors(page).nth(index).click();
  await moveCaretInParagraph(page, "end");
  await page.keyboard.press("Enter");
  await page.keyboard.type(text);
}

test("versions saved in both stale tabs keep unique labels and both edits", async ({
  page,
  context,
}) => {
  await openDraftWithHistory(page);
  await typeInParagraph(page, 0, "INT. HOUSE - DAY");
  await saveWithShortcut(page, "v0");
  await settle(page);
  const second = await openSecondTab(page, context);
  await expect(savedLabels(second)).toHaveText(["v0"]);

  await addParagraphAfter(page, 0, "Typed in tab A.");
  await saveWithShortcut(page, "v1");
  await settle(page);
  await addParagraphAfter(second, 0, "Typed in tab B.");
  await saveWithShortcut(second, "v1");
  await settle(second);

  await reloadBoth(page, second);
  for (const tab of [page, second]) {
    await historyTab(tab).click();
    // Both tabs saved "v1" from v0, so the version merged second becomes the branch v0.0
    // (`versionLabels` in src/lib/project_versions.ts): every label stays unique.
    await expect
      .poll(async () => (await savedLabels(tab).allTextContents()).sort())
      .toEqual(["v0", "v0.0", "v1"]);
    await expect.poll(async () => (await texts(tab))[0]).toBe("INT. HOUSE - DAY");
    await expect
      .poll(async () => (await texts(tab)).slice(1).sort())
      .toEqual(["Typed in tab A.", "Typed in tab B."]);
  }
});

test("Edit from here in one tab keeps the other tab's stale typing", async ({ page, context }) => {
  await openDraftWithHistory(page);
  await typeInParagraph(page, 0, "INT. HOUSE - DAY");
  await addParagraphAfter(page, 0, "Ann waits.");
  await saveWithShortcut(page, "v0");
  await typeInParagraph(page, 1, " Then leaves.");
  await saveWithShortcut(page, "v1");
  await settle(page);
  const second = await openSecondTab(page, context);

  await editFromPreview(page, "v0");
  await expect.poll(() => texts(page)).toEqual(["INT. HOUSE - DAY", "Ann waits."]);
  await settle(page);
  await typeInParagraph(second, 0, " B");
  await addParagraphAfter(second, 0, "Added in tab B.");
  await settle(second);

  const expected = ["INT. HOUSE - DAY B", "Added in tab B.", "Ann waits."];
  await reloadBoth(page, second);
  for (const tab of [page, second]) await expect.poll(() => texts(tab)).toEqual(expected);
});

test("a scene moved in one tab and edited in the other is neither duplicated nor lost", async ({
  page,
  context,
}) => {
  const second = await openTwoTabs(page, context, [
    ["Scene Heading", "INT. ONE - DAY"],
    ["Action", "One body."],
    ["Scene Heading", "INT. TWO - NIGHT"],
    ["Action", "Two body."],
  ]);

  await page.getByRole("tab", { name: /Scenes/ }).click();
  await dragScene(
    page,
    sceneButton(page, "INT. TWO - NIGHT"),
    sceneButton(page, "INT. ONE - DAY"),
    "top",
  );
  await expect
    .poll(() => texts(page))
    .toEqual(["INT. TWO - NIGHT", "Two body.", "INT. ONE - DAY", "One body."]);
  await settle(page);
  await typeInParagraph(second, 1, " Edited in tab B.");
  await addParagraphAfter(second, 1, "Added in tab B.");
  await settle(second);

  const expected = [
    "INT. TWO - NIGHT",
    "Two body.",
    "INT. ONE - DAY",
    "One body. Edited in tab B.",
    "Added in tab B.",
  ];
  await reloadBoth(page, second);
  for (const tab of [page, second]) await expect.poll(() => texts(tab)).toEqual(expected);
});

test("a note added in one tab and text typed in the other are both kept", async ({
  page,
  context,
}) => {
  const second = await openTwoTabs(page, context, [
    ["Scene Heading", "INT. HOUSE - DAY"],
    ["Action", "Ann waits."],
  ]);

  await addNote(page, "Why is she waiting?", 1);
  await notesTab(page).click();
  await expect(noteCards(page)).toHaveCount(1);
  await settle(page);
  await typeInParagraph(second, 1, " Then leaves.");
  await settle(second);

  await reloadBoth(page, second);
  for (const tab of [page, second]) {
    await expect.poll(() => texts(tab)).toEqual(["INT. HOUSE - DAY", "Ann waits. Then leaves."]);
    await notesTab(tab).click();
    await expect(noteCards(tab)).toHaveCount(1);
    await expect(noteCards(tab)).toContainText("Why is she waiting?");
  }
});

// #375: edits merge as a CRDT, so text typed into a paragraph the other tab deleted is dropped.
test("text typed into a paragraph the other tab deleted is dropped with it (#375)", async ({
  page,
  context,
}) => {
  const second = await openTwoTabs(page, context, [
    ["Scene Heading", "INT. A - DAY"],
    ["Action", "Doomed"],
    ["Action", "Keep"],
  ]);

  // Clear the paragraph, then Backspace in the empty paragraph deletes it.
  await selectAcrossParagraphs(page, [1, 0], [1, "Doomed".length]);
  await page.keyboard.press("Backspace");
  await expect.poll(() => texts(page)).toEqual(["INT. A - DAY", "", "Keep"]);
  await page.keyboard.press("Backspace");
  await expect.poll(() => texts(page)).toEqual(["INT. A - DAY", "Keep"]);
  await settle(page);
  await typeInParagraph(second, 1, " but B typed here");
  await expect
    .poll(() => texts(second))
    .toEqual(["INT. A - DAY", "Doomed but B typed here", "Keep"]);
  await settle(second);

  await reloadBoth(page, second);
  for (const tab of [page, second]) {
    await expect.poll(() => texts(tab)).toEqual(["INT. A - DAY", "Keep"]);
  }
});
