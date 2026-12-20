import { expect, type Page, test } from "@playwright/test";
import { fdxDocument, importFdx, openFreshDraft, paragraphs, renderedParagraphs } from "./helpers";

const sceneCount = 12;

/** Imports a script whose scenes are `INT. ROOM n - DAY` followed by a few Action lines. */
async function importScenes(page: Page) {
  await openFreshDraft(page);
  await importFdx(
    page,
    "Rooms.fdx",
    fdxDocument(
      Array.from({ length: sceneCount }, (_, index) => [
        { type: "Scene Heading", text: `INT. ROOM ${index + 1} - DAY` },
        ...Array.from({ length: 4 }, (_, line) => ({
          type: "Action",
          text: `Room ${index + 1}, line ${line + 1}.`,
        })),
      ]).flat(),
    ),
  );
  await expect(page.getByLabel("Screenplay title")).toHaveValue("Rooms");
  await page.getByRole("tab", { name: /Scenes/ }).click();
  const scenes = page.getByRole("navigation", { name: "Scenes" });
  await expect(scenes.getByRole("button")).toHaveCount(sceneCount);
  return scenes;
}

const sceneNames = (page: Page) =>
  page
    .getByRole("navigation", { name: "Scenes" })
    .getByRole("button")
    .evaluateAll((buttons) => buttons.map((button) => button.textContent?.slice(2) ?? ""));

test("picking a scene with the keyboard puts the caret at its heading", async ({ page }) => {
  const scenes = await importScenes(page);
  await scenes.getByRole("button", { name: /INT\. ROOM 9 - DAY/ }).focus();
  await page.keyboard.press("Enter");

  const heading = paragraphs(page).filter({ hasText: "INT. ROOM 9 - DAY" });
  await expect(page.locator(".screenplay-editable")).toBeFocused();
  await page.keyboard.type("ZZZ ");
  await expect(heading).toContainText("ZZZ INT. ROOM 9 - DAY");
  await expect(heading).toBeInViewport();
});

test("picking a scene in Annotate mode leaves the script unedited", async ({ page }) => {
  const scenes = await importScenes(page);
  await page.getByRole("tablist", { name: "Mode" }).getByRole("tab", { name: "Annotate" }).click();
  await scenes.getByRole("button", { name: /INT\. ROOM 9 - DAY/ }).click();
  await expect(paragraphs(page).filter({ hasText: "INT. ROOM 9 - DAY" })).toBeInViewport();
  await page.keyboard.type("ZZZ");
  await expect(paragraphs(page).filter({ hasText: "ZZZ" })).toHaveCount(0);
});

test("Alt+Arrow keys reorder scenes and announce the move", async ({ page }) => {
  const scenes = await importScenes(page);
  const room3 = scenes.getByRole("button", { name: /INT\. ROOM 3 - DAY/ });
  await expect(room3).toHaveAccessibleDescription(/Alt\+Up Arrow or Alt\+Down Arrow/);
  await room3.focus();

  await page.keyboard.press("Alt+ArrowUp");
  await expect(scenes.getByRole("status")).toHaveText(
    "Moved INT. ROOM 3 - DAY to position 2 of 12.",
  );
  await expect
    .poll(() => sceneNames(page))
    .toEqual([1, 3, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => `INT. ROOM ${n} - DAY`));
  await expect(room3).toBeFocused();

  await page.keyboard.press("Alt+ArrowDown");
  await page.keyboard.press("Alt+ArrowDown");
  await expect(scenes.getByRole("status")).toHaveText(
    "Moved INT. ROOM 3 - DAY to position 4 of 12.",
  );
  await expect
    .poll(() => sceneNames(page))
    .toEqual([1, 2, 4, 3, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => `INT. ROOM ${n} - DAY`));
  // The scene's Action lines moved with it.
  const texts = (await renderedParagraphs(page)).map((paragraph) => paragraph.text);
  const at = texts.indexOf("INT. ROOM 3 - DAY");
  expect(texts.slice(at, at + 2)).toEqual(["INT. ROOM 3 - DAY", "Room 3, line 1."]);
  expect(texts[at - 1]).toBe("Room 4, line 4.");
});

test("Alt+Arrow keys at either end of the list leave the order unchanged", async ({ page }) => {
  const scenes = await importScenes(page);
  const before = await sceneNames(page);

  await scenes.getByRole("button", { name: /INT\. ROOM 1 - DAY/ }).focus();
  await page.keyboard.press("Alt+ArrowUp");
  await expect(scenes.getByRole("status")).toHaveText("INT. ROOM 1 - DAY is already first.");

  await scenes.getByRole("button", { name: /INT\. ROOM 12 - DAY/ }).focus();
  await page.keyboard.press("Alt+ArrowDown");
  await expect(scenes.getByRole("status")).toHaveText("INT. ROOM 12 - DAY is already last.");

  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Space");
  expect(await sceneNames(page)).toEqual(before);
});

test("after a keyboard move, picking another scene keeps focus in the script", async ({ page }) => {
  const scenes = await importScenes(page);
  await scenes.getByRole("button", { name: /INT\. ROOM 3 - DAY/ }).focus();
  await page.keyboard.press("Alt+ArrowUp");
  await expect(scenes.getByRole("status")).toContainText("position 2 of 12");

  await scenes.getByRole("button", { name: /INT\. ROOM 9 - DAY/ }).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.type("ZZZ ");
  await expect(paragraphs(page).filter({ hasText: "ZZZ INT. ROOM 9 - DAY" })).toHaveCount(1);
  await expect(page.locator(".screenplay-editable")).toBeFocused();
});
