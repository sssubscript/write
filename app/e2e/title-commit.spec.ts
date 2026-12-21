import { expect, type Page } from "@playwright/test";
import {
  moveCaretInParagraph,
  openFreshDraft,
  paragraphs,
  renderedParagraphs,
  typeParagraphs,
} from "./helpers";
import { closeShareDialog, connection, join, share, test } from "./writers";

const title = (page: Page) => page.getByLabel("Screenplay title");

async function reloadNow(page: Page) {
  await page.reload();
  await expect(paragraphs(page).first()).toBeVisible();
  await expect(title(page)).not.toHaveValue("Opening local draft…");
}

// #374: the title is only saved on Enter or blur, and a reload doesn't blur the field.
test.fixme("a title typed without Enter or blur survives a reload (#374)", async ({ page }) => {
  await openFreshDraft(page);
  await title(page).click();
  await title(page).fill("");
  await page.keyboard.type("Typed then reloaded");
  await expect(title(page)).toBeFocused();

  await reloadNow(page);
  await expect(title(page)).toHaveValue("Typed then reloaded");
});

test("text typed at the end of a paragraph survives an immediate reload", async ({ page }) => {
  await openFreshDraft(page);
  await typeParagraphs(page, ["INT. HOUSE - DAY", "Ann waits."]);
  await page.waitForTimeout(600);

  await page.locator(".paragraph-editor").last().click();
  await moveCaretInParagraph(page, "end");
  await page.keyboard.type(" Then leaves.");
  await expect
    .poll(async () => (await renderedParagraphs(page)).map(({ text }) => text))
    .toEqual(["INT. HOUSE - DAY", "Ann waits. Then leaves."]);

  await reloadNow(page);
  await expect
    .poll(async () => (await renderedParagraphs(page)).map(({ text }) => text))
    .toEqual(["INT. HOUSE - DAY", "Ann waits. Then leaves."]);
});

// #373: a collaborator's rename replaces the title the writer is still typing.
test.fixme("a remote rename keeps the title a collaborator is typing (#373)", async ({
  alice,
  bob,
}) => {
  await openFreshDraft(alice.page);
  await typeParagraphs(alice.page, ["INT. HOUSE - DAY"]);
  const link = await share(alice.page);
  await closeShareDialog(alice.page);
  const bobPage = await join(bob, link);
  await expect(connection(bobPage)).toHaveText("2 in room");

  await title(bobPage).click();
  await title(bobPage).fill("");
  await bobPage.keyboard.type("Bob is typing a long ti");

  await title(alice.page).fill("Alice title");
  await title(alice.page).press("Enter");
  await expect(title(alice.page)).toHaveValue("Alice title");
  // Give the rename time to reach Bob, as it does about a second after Alice commits it.
  await bobPage.waitForTimeout(1_500);
  await expect(title(bobPage)).toHaveValue("Bob is typing a long ti");

  await expect(title(bobPage)).toBeFocused();
  await bobPage.keyboard.type("tle");
  await bobPage.keyboard.press("Enter");
  await expect(title(bobPage)).toHaveValue("Bob is typing a long title");
  await expect(title(alice.page)).toHaveValue("Bob is typing a long title");
});
