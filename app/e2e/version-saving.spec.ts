import { expect, type Page, test } from "@playwright/test";
import { paragraphs } from "./helpers";
import {
  editFromPreview,
  editors,
  historyTab,
  openDraftWithHistory,
  previewBar,
  previewVersion,
  savedCard,
  savedCards,
  savedLabels,
  saveWithShortcut,
  typeInParagraph,
  workingCard,
} from "./history";

const SAVED_BEFORE_PREVIEW = "Saved before viewing history";

const saveButton = (page: Page) => page.getByRole("button", { name: "Save signed version" });
const saveDialog = (page: Page) => page.getByRole("dialog", { name: "Save signed version" });
const messageInput = (page: Page) => saveDialog(page).getByPlaceholder("What changed?");
const cardsSavedBeforePreview = (page: Page) =>
  savedCards(page).filter({ hasText: SAVED_BEFORE_PREVIEW });

/** Saves v0, v1 and v2 by Ctrl/Cmd+S, each extending the first line. */
async function saveThreeVersions(page: Page) {
  await typeInParagraph(page, 0, "Line");
  await saveWithShortcut(page, "v0");
  await typeInParagraph(page, 0, " one");
  await saveWithShortcut(page, "v1");
  await typeInParagraph(page, 0, " two");
  await saveWithShortcut(page, "v2");
}

/** Restores `from` with Edit from here, changes it, and saves the result as `version`. */
async function branchAndSave(page: Page, from: string, text: string, version: string) {
  await editFromPreview(page, from);
  await typeInParagraph(page, 0, text);
  await saveWithShortcut(page, version);
}

/** Saves v0 and v1, then leaves an unsaved edit on top of v1. */
async function unsavedEditsAfterTwoVersions(page: Page) {
  await typeInParagraph(page, 0, "Line");
  await saveWithShortcut(page, "v0");
  await typeInParagraph(page, 0, " one");
  await saveWithShortcut(page, "v1");
  await typeInParagraph(page, 0, " unsaved");
  await expect(workingCard(page)).toContainText("Unsaved Changes");
}

async function reloadHistory(page: Page) {
  await page.reload();
  await expect(paragraphs(page).first()).toBeVisible();
  await historyTab(page).click();
}

test.describe("version numbering", () => {
  test.beforeEach(async ({ page }) => {
    await openDraftWithHistory(page);
  });

  test("branches from several versions are numbered per parent", async ({ page }) => {
    await saveThreeVersions(page);

    await branchAndSave(page, "v0", " A", "v0.0");
    await branchAndSave(page, "v1", " B", "v1.0");
    await branchAndSave(page, "v0.0", " C", "v0.1");
    await branchAndSave(page, "v2", " D", "v3");
    await branchAndSave(page, "v0.0", " E", "v0.2");

    const labels = ["v0.2", "v3", "v0.1", "v1.0", "v0.0", "v2", "v1", "v0"];
    await expect(savedLabels(page)).toHaveText(labels);
    await expect(savedCard(page, "v0.2")).toContainText("Current Saved Version");
    await expect(savedCard(page, "v0.1")).toContainText("Branched from v0.0");
    await expect(savedCard(page, "v3")).toContainText("After v2");

    await reloadHistory(page);
    await expect(savedLabels(page)).toHaveText(labels);
  });
});

test.describe("previewing with unsaved edits", () => {
  test.beforeEach(async ({ page }) => {
    await openDraftWithHistory(page);
  });

  test("double-clicking a card saves the edits once and opens the preview", async ({ page }) => {
    await unsavedEditsAfterTwoVersions(page);

    await savedCard(page, "v0").dblclick();
    await expect(previewBar(page)).toContainText("Viewing v0");
    await expect(savedLabels(page)).toHaveText(["v2", "v1", "v0"]);
    await expect(cardsSavedBeforePreview(page)).toHaveCount(1);
    await expect(savedCard(page, "v2")).toContainText(SAVED_BEFORE_PREVIEW);

    await reloadHistory(page);
    await expect(savedLabels(page)).toHaveText(["v2", "v1", "v0"]);
    await expect(cardsSavedBeforePreview(page)).toHaveCount(1);
    await expect(editors(page)).toHaveText(["Line one unsaved"]);

    await typeInParagraph(page, 0, " again");
    await savedCard(page, "v0").dblclick();
    await expect(previewBar(page)).toContainText("Viewing v0");
    await expect(savedLabels(page)).toHaveText(["v3", "v2", "v1", "v0"]);
    await expect(cardsSavedBeforePreview(page)).toHaveCount(2);
  });

  test("clicking two cards in quick succession saves the edits once", async ({ page }) => {
    await unsavedEditsAfterTwoVersions(page);

    await Promise.all([savedCard(page, "v0").click(), savedCard(page, "v1").click()]);
    await expect(previewBar(page)).toContainText(/Viewing v[01]/);
    await expect(savedLabels(page)).toHaveText(["v2", "v1", "v0"]);
    await expect(cardsSavedBeforePreview(page)).toHaveCount(1);
  });
});

test.describe("Save signed version dialog", () => {
  test.beforeEach(async ({ page }) => {
    await openDraftWithHistory(page);
    await typeInParagraph(page, 0, "INT. HOUSE - DAY");
  });

  test("keeps a dismissed message, ignores Ctrl/Cmd+S, and shows the message on the card", async ({
    page,
  }) => {
    await saveButton(page).click();
    await messageInput(page).fill("Opening scene");
    await page.keyboard.press("Escape");
    await expect(saveDialog(page)).toBeHidden();
    await expect(savedCards(page)).toHaveCount(0);

    await saveButton(page).click();
    await expect(messageInput(page)).toHaveValue("Opening scene");
    await page.keyboard.press("ControlOrMeta+s");
    await expect(saveDialog(page)).toBeVisible();
    await expect(savedCards(page)).toHaveCount(0);
    await expect(workingCard(page)).toContainText("Unsaved Changes");

    await saveDialog(page).getByRole("button", { name: "Save version" }).click();
    await expect(saveDialog(page)).toBeHidden();
    await expect(savedLabels(page)).toHaveText(["v0"]);
    await expect(savedCard(page, "v0")).toContainText("Opening scene");
  });

  // #351: Enter in the Save signed version dialog does nothing.
  test.fixme("Enter in the message field saves the version (#351)", async ({ page }) => {
    await saveButton(page).click();
    await messageInput(page).fill("Opening scene");
    await page.keyboard.press("Enter");
    await expect(saveDialog(page)).toBeHidden();
    await expect(savedCard(page, "v0")).toContainText("Opening scene");
  });

  test("saving while previewing keeps the preview and saves the live text", async ({ page }) => {
    await saveWithShortcut(page, "v0");
    await typeInParagraph(page, 0, " LATER");
    await saveWithShortcut(page, "v1");
    await previewVersion(page, "v0");

    await saveButton(page).click();
    await messageInput(page).fill("While previewing");
    await saveDialog(page).getByRole("button", { name: "Save version" }).click();
    await expect(saveDialog(page)).toBeHidden();

    await expect(previewBar(page)).toContainText("Viewing v0");
    await expect(savedLabels(page)).toHaveText(["v2", "v1", "v0"]);
    await expect(savedCard(page, "v2")).toContainText("While previewing");
    // The short id is the state hash, so v2 holds the same text as v1, the live version.
    const v1Hash = await savedCard(page, "v1").locator("code").textContent();
    await expect(savedCard(page, "v2").locator("code")).toHaveText(v1Hash ?? "");

    await previewBar(page).getByRole("button", { name: "Return to current version" }).click();
    await expect(editors(page)).toHaveText(["INT. HOUSE - DAY LATER"]);
    await expect(savedCard(page, "v2")).toContainText("Current Saved Version");
  });

  // #350: overlapping saves in one tab can give two cards the same version number.
  test.fixme("overlapping saves never share a version number (#350)", async ({ page }) => {
    await saveWithShortcut(page, "v0");
    await typeInParagraph(page, 0, " LATER");
    await saveButton(page).click();
    await messageInput(page).fill("Dialog save");

    await page.evaluate(() => {
      const editor = document.querySelector(".paragraph-editor");
      const save = Array.from(document.querySelectorAll("[role=dialog] button")).find(
        (button) => button.textContent === "Save version",
      ) as HTMLButtonElement | undefined;
      save?.click();
      editor?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "s", ctrlKey: true, metaKey: true, bubbles: true }),
      );
    });

    await expect(savedCards(page)).toHaveCount(3);
    const labels = await savedLabels(page).allTextContents();
    expect(new Set(labels).size).toBe(labels.length);
  });
});
