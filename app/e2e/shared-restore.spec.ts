import { expect, type Page } from "@playwright/test";
import { expectParagraphsSaved, openFreshDraft, paragraphs, renderedParagraphs } from "./helpers";
import { closeShareDialog, connection, join, share, test } from "./writers";

const historyTab = (page: Page) => page.getByRole("tab", { name: /History/ });
const savedCard = (page: Page, version: string) =>
  page
    .locator(".provenance-feed .history-card:not(.history-card--working)")
    .filter({ has: page.locator("strong").getByText(version, { exact: true }) });
const previewBar = (page: Page) => page.locator(".history-preview-bar");

async function saveWithShortcut(page: Page, version: string) {
  await page.keyboard.press("ControlOrMeta+s");
  await expect(savedCard(page, version)).toBeVisible();
}

test("Edit from here keeps a collaborator's in-flight typing and caret (#298)", async ({
  alice,
  bob,
}) => {
  const page = alice.page;
  await openFreshDraft(page);
  await historyTab(page).click();
  await page.locator(".paragraph-editor").first().click();
  await page.keyboard.type("INT. HOUSE - DAY");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Ann waits.");
  await saveWithShortcut(page, "v0");
  await page.keyboard.type(" Then leaves.");
  await saveWithShortcut(page, "v1");

  const link = await share(page);
  await closeShareDialog(page);
  const bobPage = await join(bob, link);
  await expect(connection(bobPage)).toHaveText("2 in room");
  await expect
    .poll(async () => (await renderedParagraphs(bobPage)).map(({ text }) => text))
    .toEqual(["INT. HOUSE - DAY", "Ann waits. Then leaves."]);

  await savedCard(page, "v0").click();
  await expect(previewBar(page)).toContainText("Viewing v0");

  await paragraphs(bobPage).first().locator(".paragraph-editor").click();
  await bobPage.keyboard.press("End");
  const typing = bobPage.keyboard.type(" BOBTYPING", { delay: 30 });
  await bobPage.waitForTimeout(100);
  await previewBar(page).getByRole("button", { name: "Edit from here" }).click();
  await typing;
  await bobPage.keyboard.press("Enter");
  await bobPage.keyboard.type("Bob new line");

  const expected = [
    { type: "scene-heading", text: "INT. HOUSE - DAY BOBTYPING" },
    { type: "action", text: "Bob new line" },
    { type: "action", text: "Ann waits." },
  ];
  await expect.poll(() => renderedParagraphs(page)).toEqual(expected);
  await expectParagraphsSaved(bobPage, expected);
});
