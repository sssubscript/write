import { expect, type Page } from "@playwright/test";
import { moveCaretInParagraph, openFreshDraft } from "./helpers";

/** History tab, version cards, and preview helpers shared by the version specs. */

export const historyTab = (page: Page) => page.getByRole("tab", { name: /History/ });
export const savedCards = (page: Page) =>
  page.locator(".provenance-feed .history-card:not(.history-card--working)");
/** The version label of every saved card, in History order. */
export const savedLabels = (page: Page) => savedCards(page).locator("strong");
export const workingCard = (page: Page) => page.locator(".provenance-feed .history-card--working");
export const savedCard = (page: Page, version: string) =>
  savedCards(page).filter({ has: page.locator("strong").getByText(version, { exact: true }) });
export const previewBar = (page: Page) => page.locator(".history-preview-bar");
export const editors = (page: Page) => page.locator(".paragraph-editor[data-paragraph-id]");
export const titleInput = (page: Page) => page.getByLabel("Screenplay title");

/** Appends text to a paragraph in Write mode. */
export async function typeInParagraph(page: Page, index: number, text: string) {
  await editors(page).nth(index).click();
  await moveCaretInParagraph(page, "end");
  await page.keyboard.type(text);
}

/** Saves a manual version with Ctrl/Cmd+S and waits for its card. */
export async function saveWithShortcut(page: Page, version: string) {
  await editors(page).first().focus();
  await page.keyboard.press("ControlOrMeta+s");
  await expect(savedCard(page, version)).toBeVisible();
}

export async function previewVersion(page: Page, version: string) {
  await savedCard(page, version).click();
  await expect(previewBar(page)).toContainText(`Viewing ${version}`);
}

/** Previews a version and restores it with Edit from here, making it the current version. */
export async function editFromPreview(page: Page, version: string) {
  await previewVersion(page, version);
  await previewBar(page).getByRole("button", { name: "Edit from here" }).click();
  await expect(previewBar(page)).toBeHidden();
  await expect(savedCard(page, version)).toContainText("Current Saved Version");
}

/**
 * Opens a fresh draft under a fake clock, so auto-save only runs when a test advances time,
 * and shows the History tab.
 */
export async function openDraftWithHistory(page: Page) {
  await page.clock.install();
  await openFreshDraft(page);
  await historyTab(page).click();
}
