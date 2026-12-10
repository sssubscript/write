import { expect, type Page, test } from "@playwright/test";
import { addNote, fdxDocument, openFreshDraft, paragraphs, typeParagraphs } from "./helpers";

const documentMenu = (page: Page) => page.getByRole("button", { name: "Document menu" });
const menuItems = (page: Page) => page.getByRole("menu").getByRole("menuitem");
const notesDrawer = (page: Page) => page.locator(".provenance-panel");
const activityTab = (page: Page, name: string) =>
  page.getByRole("tablist", { name: "Draft activity" }).getByRole("tab", { name });

// #245: every feature stays reachable at phone width.
test.describe("on a 390px phone", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openFreshDraft(page);
  });

  test("the notes drawer opens from the top bar with Notes, History, and Save signed version", async ({
    page,
  }) => {
    await typeParagraphs(page, ["INT. LAB - NIGHT"]);
    await addNote(page, "Tighten this");
    await expect(notesDrawer(page)).not.toBeInViewport();

    const showNotes = page.getByRole("button", { name: "Show right panel" });
    await expect(showNotes).toBeInViewport({ ratio: 1 });
    await showNotes.click();
    await expect(notesDrawer(page)).toBeInViewport({ ratio: 1 });
    await expect(notesDrawer(page)).toContainText("Tighten this");

    await activityTab(page, "History").click();
    await page.getByRole("button", { name: "Save signed version" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByPlaceholder("What changed?").fill("Phone draft");
    await dialog.getByRole("button", { name: "Save version" }).click();
    await expect(dialog).toBeHidden();
    await expect(notesDrawer(page)).toContainText("Phone draft");

    await page.getByRole("button", { name: "Hide right panel" }).click();
    await expect(notesDrawer(page)).not.toBeInViewport();
  });

  test("opening one drawer closes the other", async ({ page }) => {
    await page.getByRole("button", { name: "Show left panel" }).click();
    await expect(page.locator(".scene-panel")).toBeInViewport({ ratio: 1 });
    await page.getByRole("button", { name: "Show right panel" }).click();
    await expect(notesDrawer(page)).toBeInViewport({ ratio: 1 });
    await expect(page.locator(".scene-panel")).not.toBeInViewport();
  });

  test("the document menu offers Share, Import, export, and Save version", async ({ page }) => {
    await expect(page.getByRole("button", { name: "Share draft" })).toBeHidden();
    await expect(documentMenu(page)).toBeInViewport({ ratio: 1 });
    await documentMenu(page).click();
    await expect(menuItems(page)).toHaveText([
      "Share draft",
      "Import FDX",
      "Export Final Draft",
      "Export signed archive",
      "Save version",
    ]);
    for (const item of await menuItems(page).all()) await expect(item).toBeInViewport();

    await menuItems(page).filter({ hasText: "Share draft" }).click();
    await expect(page.getByRole("dialog")).toContainText(/invite|link/i);
    await page.keyboard.press("Escape");

    await documentMenu(page).click();
    const chooser = page.waitForEvent("filechooser");
    await menuItems(page).filter({ hasText: "Import FDX" }).click();
    await (await chooser).setFiles({
      name: "phone.fdx",
      mimeType: "application/xml",
      buffer: Buffer.from(fdxDocument([{ type: "Action", text: "Imported on a phone." }])),
    });
    await expect(paragraphs(page).first()).toContainText("Imported on a phone.");
  });
});

test("between 421px and 760px Share draft stays in the top bar, not the menu", async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 900 });
  await openFreshDraft(page);
  await expect(page.getByRole("button", { name: "Share draft" })).toBeInViewport({ ratio: 1 });
  await documentMenu(page).click();
  await expect(menuItems(page)).toHaveText([
    "Import FDX",
    "Export Final Draft",
    "Export signed archive",
    "Save version",
  ]);
});
