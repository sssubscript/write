import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { openFreshDraft, paragraphs } from "./helpers";

type SignedArchive = {
  checkpoints: { payload: { message: string }; author: { name: string } }[];
};

const usernameInput = (page: Page) => page.getByLabel("Local device username");

/** Exports the signed archive through the document menu and parses it. */
async function exportArchive(page: Page): Promise<SignedArchive> {
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Document menu" }).click();
  await page.getByRole("menuitem", { name: "Export signed archive" }).click();
  return JSON.parse(await readFile(await (await download).path(), "utf8"));
}

test.describe("local device username (#168)", () => {
  test.beforeEach(async ({ page }) => {
    await openFreshDraft(page);
  });

  test("Enter saves the name and leaves the field; Escape restores it", async ({ page }) => {
    const input = usernameInput(page);
    await input.fill("Night Writer");
    await input.press("Enter");
    await expect(input).not.toBeFocused();

    await input.fill("Typed then escaped");
    await input.press("Escape");
    await expect(input).not.toBeFocused();
    await expect(input).toHaveValue("Night Writer");

    await page.reload();
    await expect(usernameInput(page)).toHaveValue("Night Writer");
  });

  test("a whitespace-only rename shows the name still in use", async ({ page }) => {
    const input = usernameInput(page);
    const name = await input.inputValue();
    await input.fill("   ");
    await input.blur();
    await expect(input).toHaveValue(name);
  });

  test("Ctrl/Cmd+S in the field signs the version with the typed name", async ({ page }) => {
    await paragraphs(page).first().locator(".paragraph-editor").click();
    await page.keyboard.type("A kettle screams.");
    const input = usernameInput(page);
    await input.fill("Typed Name");
    await input.press("ControlOrMeta+s");
    await expect(input).toHaveValue("Typed Name");

    await expect
      .poll(async () => {
        const { checkpoints } = await exportArchive(page);
        return checkpoints
          .filter((checkpoint) => checkpoint.payload.message === "Saved with keyboard shortcut")
          .map((checkpoint) => checkpoint.author.name);
      })
      .toEqual(["Typed Name"]);
  });
});
