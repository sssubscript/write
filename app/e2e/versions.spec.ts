import { expect, type Page, test } from "@playwright/test";
import {
  addNote,
  fdxDocument,
  importFdx,
  moveCaretInParagraph,
  openFreshDraft,
  paragraphs,
  saveWithMessage,
} from "./helpers";

// Auto-save fires after 10 seconds without edits (`LocalProject.markActivity`).
const AUTO_SAVE_MS = 10_000;

const historyTab = (page: Page) => page.getByRole("tab", { name: /History/ });
const savedCards = (page: Page) =>
  page.locator(".provenance-feed .history-card:not(.history-card--working)");
const workingCard = (page: Page) => page.locator(".provenance-feed .history-card--working");
const savedCard = (page: Page, version: string) =>
  savedCards(page).filter({ has: page.locator("strong").getByText(version, { exact: true }) });
const previewBar = (page: Page) => page.locator(".history-preview-bar");
const editors = (page: Page) => page.locator(".paragraph-editor[data-paragraph-id]");
const titleInput = (page: Page) => page.getByLabel("Screenplay title");
const scriptList = (page: Page) => page.getByRole("navigation", { name: "Scripts" });

/** The previewed text of each paragraph: the historic side of the diff against the live text. */
const previewedTexts = (page: Page) =>
  page.locator(".version-diff").evaluateAll((diffs) =>
    diffs.map((diff) =>
      Array.from(diff.querySelectorAll("span:not(.version-diff__removed)"))
        .map((span) => span.textContent || "")
        .join(""),
    ),
  );

/**
 * Opens a fresh draft under a fake clock, so auto-save only runs when a test advances time,
 * and shows the History tab.
 */
async function openDraftWithHistory(page: Page) {
  await page.clock.install();
  await openFreshDraft(page);
  await historyTab(page).click();
}

/** Appends text to a paragraph in Write mode. */
async function typeInParagraph(page: Page, index: number, text: string) {
  await editors(page).nth(index).click();
  await moveCaretInParagraph(page, "end");
  await page.keyboard.type(text);
}

/** Saves a manual version with Ctrl/Cmd+S and waits for its card. */
async function saveWithShortcut(page: Page, version: string) {
  await editors(page).first().focus();
  await page.keyboard.press("ControlOrMeta+s");
  await expect(savedCard(page, version)).toBeVisible();
}

/** Saves v0 with one line, then v1 with that line extended, and returns both texts. */
async function saveTwoVersions(page: Page) {
  await typeInParagraph(page, 0, "First draft line");
  await saveWithShortcut(page, "v0");
  await typeInParagraph(page, 0, " revised");
  await saveWithShortcut(page, "v1");
  return { v0: "First draft line", v1: "First draft line revised" };
}

async function previewVersion(page: Page, version: string) {
  await savedCard(page, version).click();
  await expect(previewBar(page)).toContainText(`Viewing ${version}`);
}

async function editFromPreview(page: Page, version: string) {
  await previewVersion(page, version);
  await previewBar(page).getByRole("button", { name: "Edit from here" }).click();
  await expect(previewBar(page)).toBeHidden();
  await expect(savedCard(page, version)).toContainText("Current Saved Version");
}

test.describe("saving versions", () => {
  test.beforeEach(async ({ page }) => {
    await openDraftWithHistory(page);
  });

  test("Save signed version creates v0 as the current saved version", async ({ page }) => {
    await typeInParagraph(page, 0, "INT. HOUSE - DAY");
    await expect(workingCard(page)).toContainText("Unsaved Changes");

    await saveWithMessage(page, "Opening scene");

    await expect(savedCards(page)).toHaveCount(1);
    await expect(savedCard(page, "v0")).toContainText("Saved manually");
    await expect(savedCard(page, "v0")).toContainText("Current Saved Version");
    await expect(workingCard(page)).toBeHidden();
    await expect(historyTab(page)).toContainText("1");
  });

  test("Enter in the What changed? field saves the version and closes the dialog (#351)", async ({
    page,
  }) => {
    await typeInParagraph(page, 0, "INT. HOUSE - DAY");
    await page.getByRole("button", { name: "Save signed version" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByPlaceholder("What changed?").fill("Opening scene");
    await dialog.getByPlaceholder("What changed?").press("Enter");

    await expect(dialog).toBeHidden();
    await expect(savedCards(page)).toHaveCount(1);
    await expect(savedCard(page, "v0")).toContainText("Current Saved Version");
  });

  // #65: the "What changed?" message is stored but never shown.
  test.fixme("Save signed version shows its message on the version card", async ({ page }) => {
    await typeInParagraph(page, 0, "INT. HOUSE - DAY");
    await saveWithMessage(page, "Opening scene");
    await expect(savedCard(page, "v0")).toContainText("Opening scene");
  });

  test("Ctrl/Cmd+S saves a manual version, even with no changes since the last one", async ({
    page,
  }) => {
    await typeInParagraph(page, 0, "INT. HOUSE - DAY");
    await saveWithShortcut(page, "v0");
    await expect(savedCard(page, "v0")).toContainText("Saved manually");
    await expect(workingCard(page)).toBeHidden();

    await saveWithShortcut(page, "v1");
    await expect(savedCards(page)).toHaveCount(2);
    await expect(savedCard(page, "v1")).toContainText("Saved manually");
    await expect(savedCard(page, "v1")).toContainText("Current Saved Version");
    await expect(savedCard(page, "v0")).not.toContainText("Current Saved Version");
  });

  test("pausing for more than 10 seconds saves a version automatically", async ({ page }) => {
    await typeInParagraph(page, 0, "INT. HOUSE - DAY");
    await expect(workingCard(page)).toContainText("Current Working Version");

    await page.clock.runFor(AUTO_SAVE_MS - 1_000);
    await expect(workingCard(page)).toBeVisible();
    await expect(savedCards(page)).toHaveCount(0);

    await page.clock.runFor(2_000);
    await expect(savedCards(page)).toHaveCount(1);
    await expect(savedCard(page, "v0")).toContainText("Saved automatically");
    await expect(savedCard(page, "v0")).toContainText("Current Saved Version");
    await expect(workingCard(page)).toBeHidden();
  });

  // #66: a title-only change leaves "Unsaved Changes" that auto-save never clears.
  test.fixme("renaming the script does not leave a stuck working version", async ({ page }) => {
    await typeInParagraph(page, 0, "INT. HOUSE - DAY");
    await saveWithShortcut(page, "v0");

    await titleInput(page).fill("Renamed script");
    await titleInput(page).blur();
    await page.clock.runFor(AUTO_SAVE_MS + 1_000);

    await expect(workingCard(page)).toBeHidden();
  });
});

test.describe("previewing versions", () => {
  test.beforeEach(async ({ page }) => {
    await openDraftWithHistory(page);
  });

  test("previewing an older version is read-only until returning to the current version", async ({
    page,
  }) => {
    const texts = await saveTwoVersions(page);

    await previewVersion(page, "v0");
    await expect(page.locator(".screenplay-page--history-preview").first()).toBeVisible();
    await expect(editors(page)).toHaveCount(0);
    expect(await previewedTexts(page)).toEqual([texts.v0]);
    await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Redo" })).toBeDisabled();

    await previewBar(page).getByRole("button", { name: "Return to current version" }).click();
    await expect(previewBar(page)).toBeHidden();
    await expect(editors(page)).toHaveText([texts.v1]);
    await expect(page.getByRole("button", { name: "Undo" })).toBeEnabled();
    await expect(savedCard(page, "v1")).toContainText("Current Saved Version");
  });

  // #198: ＋ Element inserted an unseen paragraph into the live script during a preview.
  test("＋ Element is disabled while previewing and leaves the live script alone", async ({
    page,
  }) => {
    const texts = await saveTwoVersions(page);
    const insertElement = page.getByRole("button", { name: /Element/ });

    await previewVersion(page, "v0");
    await expect(insertElement).toBeDisabled();
    await insertElement.click({ force: true });
    await expect(page.locator(".element-menu")).toBeHidden();

    await previewBar(page).getByRole("button", { name: "Return to current version" }).click();
    await expect(previewBar(page)).toBeHidden();
    await expect(editors(page)).toHaveText([texts.v1]);
    await expect(insertElement).toBeEnabled();
  });

  test("Edit from here on an older version branches as v0.0, then v0.1", async ({ page }) => {
    const texts = await saveTwoVersions(page);

    await editFromPreview(page, "v0");
    await expect(editors(page)).toHaveText([texts.v0]);
    await typeInParagraph(page, 0, " branch A");
    await saveWithShortcut(page, "v0.0");
    await expect(savedCard(page, "v0.0")).toContainText("Current Saved Version");

    await editFromPreview(page, "v0");
    await typeInParagraph(page, 0, " branch B");
    await saveWithShortcut(page, "v0.1");
    await expect(savedCard(page, "v0.1")).toContainText("Current Saved Version");
    await expect(savedCard(page, "v0.0")).toContainText("Branched from v0");
    await expect(savedCard(page, "v1")).toContainText("After v0");
    await expect(savedCards(page)).toHaveCount(4);

    await previewVersion(page, "v1");
    expect(await previewedTexts(page)).toEqual([texts.v1]);
  });

  test("the Scenes and Notes sidebars reflect the previewed version", async ({ page }) => {
    await typeInParagraph(page, 0, "INT. HOUSE - DAY");
    await saveWithShortcut(page, "v0");
    await typeInParagraph(page, 0, " LATER");
    await addNote(page, "Too dark?");
    await saveWithShortcut(page, "v1");
    const scenes = page.locator(".scene-panel .scene-list");
    const notesTab = page.getByRole("tab", { name: /^Notes/ });
    await expect(scenes).toContainText("INT. HOUSE - DAY LATER");
    await expect(notesTab).toContainText("1");

    await previewVersion(page, "v0");
    await expect(scenes).toContainText("INT. HOUSE - DAY");
    await expect(scenes).not.toContainText("LATER");
    await expect(notesTab).toContainText("0");
  });

  test("Edit from here restores the version's notes and survives a reload", async ({ page }) => {
    const notesTab = page.getByRole("tab", { name: /^Notes/ });
    const undo = page.getByRole("button", { name: "Undo" });
    await typeInParagraph(page, 0, "First draft line");
    await saveWithShortcut(page, "v0");
    await addNote(page, "Too dark?");
    await page.getByRole("tablist", { name: "Mode" }).getByRole("tab", { name: "Write" }).click();
    await typeInParagraph(page, 0, " revised");
    await saveWithShortcut(page, "v1");
    await expect(notesTab).toContainText("1");

    await historyTab(page).click();
    await editFromPreview(page, "v0");
    await expect(editors(page)).toHaveText(["First draft line"]);
    await expect(notesTab).toContainText("0");
    await expect(undo).toBeDisabled();

    await typeInParagraph(page, 0, " branched");
    await saveWithShortcut(page, "v0.0");

    await page.reload();
    await expect(paragraphs(page).first()).toBeVisible();
    await historyTab(page).click();
    await expect(editors(page)).toHaveText(["First draft line branched"]);
    await expect(savedCards(page).locator("strong")).toHaveText(["v0.0", "v1", "v0"]);
    await expect(savedCard(page, "v0.0")).toContainText("Current Saved Version");
    await expect(page.locator(".audit-stamp strong")).toHaveText(/^(\d+)\/\1 signatures verified$/);
  });

  test("a preview stays read-only in Single page and Annotate mode", async ({ page }) => {
    const texts = await saveTwoVersions(page);
    await previewVersion(page, "v0");

    await page.getByRole("button", { name: "Single page" }).click();
    await expect(page.getByRole("button", { name: "Paged view" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.locator(".version-diff")).toHaveCount(1);
    expect(await previewedTexts(page)).toEqual([texts.v0]);

    await page
      .getByRole("tablist", { name: "Mode" })
      .getByRole("tab", { name: "Annotate" })
      .click();
    await expect(page.locator(".annotation-selectable")).toHaveCount(0);
    await page.locator(".version-diff").first().selectText();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await page.getByRole("tablist", { name: "Mode" }).getByRole("tab", { name: "Write" }).click();
    const diffText = await page.locator(".version-diff").first().textContent();
    await page.locator(".version-diff").first().click();
    await page.keyboard.type("typed");
    await page.keyboard.press("Backspace");
    await expect(page.locator(".version-diff").first()).toHaveText(diffText ?? "");
    expect(await previewedTexts(page)).toEqual([texts.v0]);
    await expect(editors(page)).toHaveCount(0);

    await previewBar(page).getByRole("button", { name: "Return to current version" }).click();
    await expect(editors(page)).toHaveText([texts.v1]);
  });

  test("clicking the Current Saved Version card does not start a preview", async ({ page }) => {
    const texts = await saveTwoVersions(page);
    await expect(savedCard(page, "v1")).toContainText("Current Saved Version");

    await savedCard(page, "v1").click();
    await expect(previewBar(page)).toBeHidden();
    await expect(editors(page)).toHaveText([texts.v1]);
  });
});

test.describe("versions across reloads and scripts", () => {
  test.beforeEach(async ({ page }) => {
    await openDraftWithHistory(page);
  });

  test("versions and the current version survive a reload", async ({ page }) => {
    const texts = await saveTwoVersions(page);
    await editFromPreview(page, "v0");

    await page.reload();
    await expect(paragraphs(page).first()).toBeVisible();
    await historyTab(page).click();

    await expect(savedCards(page)).toHaveCount(2);
    await expect(savedCard(page, "v0")).toContainText("Current Saved Version");
    await expect(savedCard(page, "v1")).toContainText("After v0");
    await expect(editors(page)).toHaveText([texts.v0]);
  });

  // Regression test for #69: a reload used to reopen the original local draft.
  test("reload reopens the last-open script", async ({ page }) => {
    await importFdx(
      page,
      "Kitchen.fdx",
      fdxDocument([{ type: "Scene Heading", text: "INT. KITCHEN - NIGHT" }]),
    );
    await expect(titleInput(page)).toHaveValue("Kitchen");

    await page.reload();
    await expect(paragraphs(page).first()).toBeVisible();
    await expect(titleInput(page)).toHaveValue("Kitchen");
  });

  test("switching scripts while previewing leaves preview and shows the other script's History", async ({
    page,
  }) => {
    await saveTwoVersions(page);
    const firstTitle = await titleInput(page).inputValue();

    await importFdx(
      page,
      "Kitchen.fdx",
      fdxDocument([{ type: "Scene Heading", text: "INT. KITCHEN - NIGHT" }]),
    );
    await expect(titleInput(page)).toHaveValue("Kitchen");
    await saveWithShortcut(page, "v0");
    await expect(savedCards(page)).toHaveCount(1);

    await scriptList(page).getByRole("button", { name: firstTitle }).click();
    await expect(titleInput(page)).toHaveValue(firstTitle);
    await expect(savedCards(page)).toHaveCount(2);
    await previewVersion(page, "v0");

    await scriptList(page)
      .getByRole("button", { name: /Kitchen/ })
      .click();
    await expect(titleInput(page)).toHaveValue("Kitchen");
    await expect(previewBar(page)).toBeHidden();
    await expect(savedCards(page)).toHaveCount(1);
    await expect(editors(page)).toHaveText(["INT. KITCHEN - NIGHT"]);
  });
});
