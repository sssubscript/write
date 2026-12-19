import { expect, type Page } from "@playwright/test";
import { moveCaretInParagraph, openFreshDraft, paragraphs, typeParagraphs } from "./helpers";
import { closeShareDialog, connection, join, share, test, type Writer } from "./writers";

const HEADING = 0;
const ACTION = 1;
const V0 = ["INT. LIGHTHOUSE - NIGHT", "Mara climbs the stairs."];
const V1 = [V0[HEADING], `${V0[ACTION]} The lamp is dark.`];

const historyTab = (page: Page) => page.getByRole("tab", { name: /History/ });
const editors = (page: Page) => page.locator(".paragraph-editor[data-paragraph-id]");
const titleInput = (page: Page) => page.getByLabel("Screenplay title");
const previewBar = (page: Page) => page.locator(".history-preview-bar");
const editFromHere = (page: Page) =>
  previewBar(page).getByRole("button", { name: "Edit from here" });
const savedCard = (page: Page, version: string) =>
  page
    .locator(".provenance-feed .history-card:not(.history-card--working)")
    .filter({ has: page.locator("strong").getByText(version, { exact: true }) });

/** Saves a manual version with Ctrl/Cmd+S and waits for its card. */
async function saveVersion(page: Page, version: string) {
  await editors(page).first().focus();
  await page.keyboard.press("ControlOrMeta+s");
  await expect(savedCard(page, version)).toBeVisible();
}

async function previewVersion(page: Page, version: string) {
  await savedCard(page, version).click();
  await expect(previewBar(page)).toContainText(`Viewing ${version}`);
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

/** Commits the edited paragraph by moving focus to the title input. */
const commitEdit = (page: Page) => titleInput(page).focus();

/**
 * Alice writes v0, extends its action line as v1, and shares the draft; Bob joins it. Both
 * writers end on the History tab with v1 as the current saved version, and the joined tab is
 * returned as Bob's page.
 */
async function sharedVersions(alice: Writer, bob: Writer) {
  await openFreshDraft(alice.page);
  await historyTab(alice.page).click();
  await typeParagraphs(alice.page, V0);
  await saveVersion(alice.page, "v0");
  await editors(alice.page).nth(ACTION).click();
  await moveCaretInParagraph(alice.page, "end");
  await alice.page.keyboard.type(V1[ACTION].slice(V0[ACTION].length));
  await saveVersion(alice.page, "v1");
  const link = await share(alice.page);
  await closeShareDialog(alice.page);

  await openFreshDraft(bob.page);
  const bobPage = await join(bob, link);
  await expect(connection(alice.page)).toHaveText("2 in room");
  await expect(connection(bobPage)).toHaveText("2 in room");
  await expect(editors(bobPage)).toHaveText(V1);
  await historyTab(bobPage).click();
  await expect(savedCard(bobPage, "v1")).toContainText("Current Saved Version");
  return bobPage;
}

test("Edit from here by both writers at once restores v0 without duplicating it", async ({
  alice,
  bob,
}) => {
  const bobPage = await sharedVersions(alice, bob);
  await previewVersion(alice.page, "v0");
  await previewVersion(bobPage, "v0");

  await Promise.all([editFromHere(alice.page).click(), editFromHere(bobPage).click()]);
  for (const page of [alice.page, bobPage]) {
    await expect(previewBar(page)).toBeHidden();
    await expect(editors(page)).toHaveText(V0);
  }
  // Let any late sync land before checking that nothing was duplicated.
  await alice.page.waitForTimeout(1_000);
  for (const page of [alice.page, bobPage]) {
    await expect(editors(page)).toHaveText(V0);
    await page.reload();
    await expect(paragraphs(page).first()).toBeVisible();
    await expect(editors(page)).toHaveText(V0);
  }
});

const savedLabels = (page: Page) =>
  page.locator(".provenance-feed .history-card:not(.history-card--working) strong");
const workingCard = (page: Page) => page.locator(".provenance-feed .history-card--working");

/** Appends `text` to a paragraph by typing at its end. */
async function appendTo(page: Page, paragraph: number, text: string) {
  await editors(page).nth(paragraph).click();
  await moveCaretInParagraph(page, "end");
  await page.keyboard.type(text);
}

// Writers pause 10 seconds before saving; all but one wait 3 seconds more (`autoSaveDelay`).
const AUTO_SAVE_MS = 13_000;
const COLLABORATOR_SAVE_MS = 3_000;

test("when both writers pause, one automatic version is saved for both (#358)", async ({
  alice,
  bob,
}) => {
  test.slow();
  const bobPage = await sharedVersions(alice, bob);
  const pages = [alice.page, bobPage];
  await historyTab(alice.page).click();

  await Promise.all([appendTo(alice.page, HEADING, " ALICE"), appendTo(bobPage, ACTION, " BOB")]);
  const edited = [`${V1[HEADING]} ALICE`, `${V1[ACTION]} BOB`];
  for (const page of pages) {
    await expect(editors(page)).toHaveText(edited);
    await expect(workingCard(page)).toBeVisible();
  }

  for (const page of pages) {
    await expect(savedCard(page, "v2")).toBeVisible({ timeout: AUTO_SAVE_MS * 2 });
  }
  // Give a second, late automatic save time to appear before checking there is only one.
  await alice.page.waitForTimeout(COLLABORATOR_SAVE_MS * 2);
  for (const page of pages) {
    await expect(savedLabels(page)).toHaveText(["v2", "v1", "v0"]);
    await expect(savedCard(page, "v2")).toContainText("Saved automatically");
    await expect(savedCard(page, "v2")).toContainText("Current Saved Version");
    await expect(workingCard(page)).toBeHidden();
    await expect(editors(page)).toHaveText(edited);
  }
});

test("an idle collaborator's caret stays put when a writer restores a version", async ({
  alice,
  bob,
}) => {
  const bobPage = await sharedVersions(alice, bob);
  await placeCaret(bobPage, HEADING, 4);

  await previewVersion(alice.page, "v0");
  await editFromHere(alice.page).click();
  await expect(editors(bobPage)).toHaveText(V0);

  await bobPage.keyboard.type("X");
  const heading = `${V0[HEADING].slice(0, 4)}X${V0[HEADING].slice(4)}`;
  await expect(editors(bobPage).nth(HEADING)).toHaveText(heading);
  await commitEdit(bobPage);
  await expect(editors(alice.page).nth(HEADING)).toHaveText(heading);
});

// #298: Edit from here replaces every paragraph, garbling a collaborator who is typing.
test.fixme("a typing collaborator isn't garbled when a writer restores a version (#298)", async ({
  alice,
  bob,
}) => {
  const bobPage = await sharedVersions(alice, bob);
  await placeCaret(bobPage, HEADING, V0[HEADING].length);
  await previewVersion(alice.page, "v0");

  const typed = " TWO";
  await Promise.all([
    bobPage.keyboard.type(typed, { delay: 30 }),
    (async () => {
      await alice.page.waitForTimeout(100);
      await editFromHere(alice.page).click();
    })(),
  ]);
  await expect(editors(bobPage).nth(HEADING)).toHaveText(`${V0[HEADING]}${typed}`);

  await bobPage.keyboard.press("Enter");
  await expect(editors(bobPage)).toHaveCount(V0.length + 1);
  await expect(editors(bobPage).nth(HEADING + 1)).toHaveText("");
  await commitEdit(bobPage);
  await expect(editors(alice.page).nth(HEADING)).toHaveText(`${V0[HEADING]}${typed}`);
});

test("a collaborator's restore changes the Current Saved Version for both writers", async ({
  alice,
  bob,
}) => {
  const bobPage = await sharedVersions(alice, bob);

  await previewVersion(alice.page, "v0");
  await editFromHere(alice.page).click();

  for (const page of [alice.page, bobPage]) {
    await expect(savedCard(page, "v0")).toContainText("Current Saved Version");
    await expect(savedCard(page, "v1")).not.toContainText("Current Saved Version");
    await expect(editors(page)).toHaveText(V0);
  }
});

test("Both writers saving at the same moment get distinct version numbers (#350)", async ({
  alice,
  bob,
}) => {
  const bobPage = await sharedVersions(alice, bob);
  const save = (page: Page) =>
    page.evaluate(() => {
      const editor = document.querySelector(".paragraph-editor");
      const isMac = navigator.platform.toLowerCase().includes("mac");
      editor?.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "s",
          ctrlKey: !isMac,
          metaKey: isMac,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
  const cardNumbers = (page: Page) =>
    page
      .locator(".provenance-feed .history-card:not(.history-card--working) strong")
      .allTextContents();

  for (let round = 0; round < 3; round += 1) {
    await Promise.all([save(alice.page), save(bobPage)]);
    await expect.poll(async () => (await cardNumbers(alice.page)).length).toBe(4 + round * 2);
    await expect.poll(async () => (await cardNumbers(bobPage)).length).toBe(4 + round * 2);
  }

  await expect
    .poll(async () => (await cardNumbers(alice.page)).sort())
    .toEqual((await cardNumbers(bobPage)).sort());
  const numbers = await cardNumbers(alice.page);
  expect(new Set(numbers).size).toBe(numbers.length);
  await alice.page.reload();
  await historyTab(alice.page).click();
  await expect.poll(async () => new Set(await cardNumbers(alice.page)).size).toBe(8);
});
