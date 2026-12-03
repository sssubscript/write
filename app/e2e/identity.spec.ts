import { expect, type Page, test } from "@playwright/test";
import { addNote, openFreshDraft, paragraphs, typeParagraphs } from "./helpers";

const nameInput = (page: Page) => page.getByLabel("Local device username");
const noteAuthors = (page: Page) => page.locator(".provenance-feed .note-card .note-head strong");

/** Types a name into the username field and leaves it, which saves on blur. */
async function renameByBlur(page: Page, name: string) {
  await nameInput(page).fill(name);
  await page.getByLabel("Screenplay title").focus();
}

/** Reloads and waits for the editor and the stored identity. */
async function reloadDraft(page: Page) {
  await page.reload();
  await expect(paragraphs(page).first()).toBeVisible();
  await expect(nameInput(page)).toBeVisible();
}

test.describe("identity card", () => {
  test.beforeEach(async ({ page }) => {
    await openFreshDraft(page);
    await expect(nameInput(page)).not.toHaveValue("");
  });

  test("blur saves the new name and it survives a reload", async ({ page }) => {
    await renameByBlur(page, "Ada Lovelace");
    await reloadDraft(page);
    await expect(nameInput(page)).toHaveValue("Ada Lovelace");
  });

  test("new notes are signed with the new name and older notes keep the old one", async ({
    page,
  }) => {
    const original = await nameInput(page).inputValue();
    await typeParagraphs(page, ["INT. OFFICE - DAY", "Phones ring."]);
    await addNote(page, "Before rename");

    await renameByBlur(page, "Grace Hopper");
    await addNote(page, "After rename", 1);

    // Notes list newest first.
    await expect(noteAuthors(page)).toHaveText(["Grace Hopper", original]);
    await reloadDraft(page);
    await expect(noteAuthors(page)).toHaveText(["Grace Hopper", original]);
  });

  test("a blank name keeps the previous name", async ({ page }) => {
    await renameByBlur(page, "Katherine Johnson");
    await renameByBlur(page, "   ");
    await reloadDraft(page);
    await expect(nameInput(page)).toHaveValue("Katherine Johnson");
  });

  // #168: the uncontrolled input keeps showing the blank text until reload.
  test.fixme("a blank name shows the previous name in the field", async ({ page }) => {
    await renameByBlur(page, "Katherine Johnson");
    await renameByBlur(page, "   ");
    await expect(nameInput(page)).toHaveValue("Katherine Johnson");
  });

  // #168: the username field has no keyboard handling, so these are blur-only today.
  test.fixme("Enter commits, Escape restores, and Ctrl/Cmd+S signs with the typed name", async ({
    page,
  }) => {
    await nameInput(page).fill("Entered Name");
    await nameInput(page).press("Enter");
    await expect(nameInput(page)).not.toBeFocused();
    await reloadDraft(page);
    await expect(nameInput(page)).toHaveValue("Entered Name");

    await nameInput(page).fill("Discarded Name");
    await nameInput(page).press("Escape");
    await expect(nameInput(page)).toHaveValue("Entered Name");
    await page.getByLabel("Screenplay title").focus();
    await reloadDraft(page);
    await expect(nameInput(page)).toHaveValue("Entered Name");
  });

  test("a 300+ character name is stored and the card stays inside the panel", async ({ page }) => {
    const longName = `Very${"-long".repeat(70)}-name`;
    expect(longName.length).toBeGreaterThan(300);

    await renameByBlur(page, longName);
    await reloadDraft(page);
    await expect(nameInput(page)).toHaveValue(longName);

    const panel = await page.locator(".scene-panel").boundingBox();
    const card = await page.locator(".local-card").boundingBox();
    if (!panel || !card) throw new Error("The scene panel or identity card is not rendered");
    expect(card.x).toBeGreaterThanOrEqual(panel.x);
    expect(card.x + card.width).toBeLessThanOrEqual(panel.x + panel.width);
    expect(card.y + card.height).toBeLessThanOrEqual(panel.y + panel.height);
  });
});
