import { expect, type Page } from "@playwright/test";
import { openFreshDraft, paragraphs, typeParagraphs } from "./helpers";
import {
  editors,
  historyTab,
  savedCard,
  savedCards,
  savedLabels,
  typeInParagraph,
  workingCard,
} from "./history";
import { closeShareDialog, connection, join, share, test, type Writer } from "./writers";

// Auto-save fires after 10 seconds without edits (`LocalProject.markActivity`).
const AUTO_SAVE_MS = 10_000;
const SAVE_ROUNDS = 5;

const HEADING = 0;
const ACTION = 1;
const LINES = ["INT. LIGHTHOUSE - NIGHT", "Mara climbs the stairs."];
const EDITED = [`${LINES[HEADING]} ALICE`, `${LINES[ACTION]} BOB`];

/** Alice writes two lines and shares the draft; Bob joins. Returns both pages on the History tab. */
async function sharedDraft(alice: Writer, bob: Writer) {
  await openFreshDraft(alice.page);
  await typeParagraphs(alice.page, LINES);
  const link = await share(alice.page);
  await closeShareDialog(alice.page);

  await openFreshDraft(bob.page);
  const bobPage = await join(bob, link);
  await expect(connection(alice.page)).toHaveText("2 in room");
  await expect(connection(bobPage)).toHaveText("2 in room");
  await expect(editors(bobPage)).toHaveText(LINES);
  const pages = [alice.page, bobPage];
  for (const page of pages) await historyTab(page).click();
  return pages;
}

/** Fires Ctrl/Cmd+S on a page's editor without waiting for the save to finish. */
const pressSave = (page: Page) =>
  page.locator(".paragraph-editor").first().dispatchEvent("keydown", {
    key: "s",
    ctrlKey: true,
    metaKey: true,
    bubbles: true,
  });

async function expectUniqueLabels(page: Page) {
  const labels = await savedLabels(page).allTextContents();
  expect(labels.length).toBe(new Set(labels).size);
}

// #350: two writers saving at the same moment get the same version number.
test.fixme("simultaneous Ctrl/Cmd+S in both writers never duplicates a version number (#350)", async ({
  alice,
  bob,
}) => {
  const pages = await sharedDraft(alice, bob);

  for (let round = 1; round <= SAVE_ROUNDS; round += 1) {
    await Promise.all(pages.map(pressSave));
    for (const page of pages) await expect(savedCards(page)).toHaveCount(round * 2);
  }
  for (const page of pages) {
    await expectUniqueLabels(page);
    await page.reload();
    await expect(paragraphs(page).first()).toBeVisible();
    await historyTab(page).click();
    await expect(savedCards(page)).toHaveCount(SAVE_ROUNDS * 2);
    await expectUniqueLabels(page);
  }
});

// #358: the second writer's timer saves a duplicate automatic version of the same text.
test.fixme("when both writers pause, one automatic version is saved for both", async ({
  alice,
  bob,
}) => {
  test.setTimeout(60_000);
  const pages = await sharedDraft(alice, bob);
  // Each writer's timer starts at their own last edit, and a collaborator's edit doesn't restart
  // it. Edit at the same moment and wait for both edits to sync, so the two timers fire with
  // the same text and the second automatic save has nothing new to save.
  await Promise.all([
    typeInParagraph(pages[0], HEADING, " ALICE"),
    typeInParagraph(pages[1], ACTION, " BOB"),
  ]);
  for (const page of pages) {
    await expect(editors(page)).toHaveText(EDITED);
    await expect(workingCard(page)).toBeVisible();
  }

  for (const page of pages) {
    await expect(savedCards(page)).toHaveCount(1, { timeout: AUTO_SAVE_MS * 2 });
  }
  // Give a second, late automatic save time to appear before checking there is only one.
  await pages[0].waitForTimeout(5_000);
  for (const page of pages) {
    await expect(savedLabels(page)).toHaveText(["v0"]);
    await expect(savedCard(page, "v0")).toContainText("Saved automatically");
    await expect(savedCard(page, "v0")).toContainText("Current Saved Version");
    await expect(workingCard(page)).toBeHidden();
  }
  for (const page of pages) await expect(editors(page)).toHaveText(EDITED);
});
