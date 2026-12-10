import { expect, type Locator, type Page, test } from "@playwright/test";
import { fdxDocument, importFdx, openFreshDraft, paragraphs, renderedParagraphs } from "./helpers";

const titleInput = (page: Page) => page.getByLabel("Screenplay title");
const detailsDialog = (page: Page) => page.getByRole("dialog", { name: "Screenplay details" });
const genreButton = (page: Page, genre: string) =>
  detailsDialog(page).getByRole("button", { name: genre, exact: true });
const logline = (page: Page) => detailsDialog(page).getByLabel("Logline");
const genreChip = (page: Page, genre: string) =>
  page.getByRole("button", { name: `Edit ${genre} screenplay details` });
const scenesTab = (page: Page) => page.getByRole("tab", { name: /Scenes/ });
const scenesNav = (page: Page) => page.getByRole("navigation", { name: "Scenes" });
const sceneButton = (page: Page, heading: string) =>
  scenesNav(page).getByRole("button").filter({ hasText: heading });
const auditStamp = (page: Page) => page.locator(".audit-stamp");

/** Waits past the edit commit debounce, reloads, and waits for the editor. */
async function reload(page: Page) {
  await page.waitForTimeout(600);
  await page.reload();
  await expect(paragraphs(page).first()).toBeVisible();
}

async function renameTitle(page: Page, title: string, key: "Enter" | "Escape" = "Enter") {
  await titleInput(page).fill(title);
  await titleInput(page).press(key);
}

test.describe("screenplay title", () => {
  test.beforeEach(async ({ page }) => {
    await openFreshDraft(page);
  });

  test("a title renamed with Enter survives a reload", async ({ page }) => {
    await renameTitle(page, "The Long Night");
    await expect(titleInput(page)).not.toBeFocused();
    await expect(titleInput(page)).toHaveValue("The Long Night");

    await reload(page);
    await expect(titleInput(page)).toHaveValue("The Long Night");
  });

  // Escape still saves the typed title: #106.
  test.fixme("Escape restores the old title, before and after a reload", async ({ page }) => {
    await renameTitle(page, "Kept Title");
    await renameTitle(page, "Typed then escaped", "Escape");
    await expect(titleInput(page)).toHaveValue("Kept Title");

    await reload(page);
    await expect(titleInput(page)).toHaveValue("Kept Title");
  });

  test("a blank title is saved as Untitled screenplay", async ({ page }) => {
    await renameTitle(page, "Named");
    await expect(titleInput(page)).toHaveValue("Named");
    await renameTitle(page, "   ");
    await expect(titleInput(page)).toHaveValue("Untitled screenplay");

    await reload(page);
    await expect(titleInput(page)).toHaveValue("Untitled screenplay");
  });

  test("surrounding spaces are trimmed in the field", async ({ page }) => {
    await renameTitle(page, "  Padded  ");
    await expect(titleInput(page)).toHaveValue("Padded");

    await reload(page);
    await expect(titleInput(page)).toHaveValue("Padded");
  });

  // The field keeps the raw draft when normalising leaves the saved title unchanged: #106.
  test.fixme("the field shows the saved title when normalising does not change it", async ({
    page,
  }) => {
    await renameTitle(page, "   ");
    await expect(titleInput(page)).toHaveValue("Untitled screenplay");

    await renameTitle(page, "Padded");
    await renameTitle(page, "Padded   ");
    await expect(titleInput(page)).toHaveValue("Padded");
  });
});

test.describe("Screenplay details dialog", () => {
  test.beforeEach(async ({ page }) => {
    await openFreshDraft(page);
    await page.getByRole("button", { name: "Edit screenplay details" }).click();
    await expect(detailsDialog(page)).toBeVisible();
  });

  test("allows at most two genres", async ({ page }) => {
    await expect(detailsDialog(page)).toContainText("0/2 selected");
    await genreButton(page, "Comedy").click();
    await genreButton(page, "Horror").click();

    await expect(detailsDialog(page)).toContainText("2/2 selected");
    await expect(genreButton(page, "Comedy")).toHaveAttribute("aria-pressed", "true");
    await expect(genreButton(page, "Horror")).toHaveAttribute("aria-pressed", "true");
    for (const genre of [
      "Drama",
      "Sci-Fi",
      "Action",
      "Adventure",
      "Thriller",
      "Fantasy",
      "Western",
    ])
      await expect(genreButton(page, genre)).toBeDisabled();

    await genreButton(page, "Comedy").click();
    await expect(detailsDialog(page)).toContainText("1/2 selected");
    await expect(genreButton(page, "Drama")).toBeEnabled();
  });

  test("the logline stops at 1000 characters and Enter adds a newline", async ({ page }) => {
    await logline(page).fill("x".repeat(999));
    await logline(page).press("End");
    await page.keyboard.type("yz");
    await expect(logline(page)).toHaveValue(`${"x".repeat(999)}y`);
    await expect(detailsDialog(page)).toContainText("1000/1000");

    await logline(page).fill("First line");
    await logline(page).press("Enter");
    await page.keyboard.type("Second line");
    await expect(detailsDialog(page)).toBeVisible();
    await expect(logline(page)).toHaveValue("First line\nSecond line");
  });

  test("Save shows the genres and logline, which persist and reopen the dialog", async ({
    page,
  }) => {
    await genreButton(page, "Drama").click();
    await genreButton(page, "Western").click();
    await logline(page).fill("A sheriff hunts the outlaw who raised him.");
    await detailsDialog(page).getByRole("button", { name: "Save details" }).click();

    await expect(detailsDialog(page)).toBeHidden();
    await expect(genreChip(page, "Drama")).toBeVisible();
    await expect(genreChip(page, "Western")).toBeVisible();
    await expect(page.locator(".document-logline")).toHaveText(
      "A sheriff hunts the outlaw who raised him.",
    );

    await reload(page);
    await expect(genreChip(page, "Drama")).toBeVisible();
    await expect(genreChip(page, "Western")).toBeVisible();
    await expect(page.locator(".document-logline")).toHaveText(
      "A sheriff hunts the outlaw who raised him.",
    );

    await genreChip(page, "Western").click();
    await expect(detailsDialog(page)).toBeVisible();
    await expect(detailsDialog(page)).toContainText("2/2 selected");
    await expect(genreButton(page, "Drama")).toHaveAttribute("aria-pressed", "true");
    await expect(logline(page)).toHaveValue("A sheriff hunts the outlaw who raised him.");
  });

  for (const dismiss of ["Cancel", "Escape"] as const) {
    test(`${dismiss} discards the draft genres and logline`, async ({ page }) => {
      await genreButton(page, "Comedy").click();
      await logline(page).fill("Saved logline.");
      await detailsDialog(page).getByRole("button", { name: "Save details" }).click();
      await expect(detailsDialog(page)).toBeHidden();

      await genreChip(page, "Comedy").click();
      await genreButton(page, "Comedy").click();
      await genreButton(page, "Fantasy").click();
      await logline(page).fill("Draft logline.");
      if (dismiss === "Cancel")
        await detailsDialog(page).getByRole("button", { name: "Cancel" }).click();
      else await page.keyboard.press("Escape");
      await expect(detailsDialog(page)).toBeHidden();

      await expect(genreChip(page, "Comedy")).toBeVisible();
      await expect(genreChip(page, "Fantasy")).toBeHidden();
      await expect(page.locator(".document-logline")).toHaveText("Saved logline.");

      await page.getByRole("button", { name: "Edit screenplay details" }).click();
      await expect(genreButton(page, "Comedy")).toHaveAttribute("aria-pressed", "true");
      await expect(genreButton(page, "Fantasy")).toHaveAttribute("aria-pressed", "false");
      await expect(logline(page)).toHaveValue("Saved logline.");
    });
  }

  test("a whitespace-only logline clears it", async ({ page }) => {
    await logline(page).fill("Something happens.");
    await detailsDialog(page).getByRole("button", { name: "Save details" }).click();
    await expect(page.locator(".document-logline")).toHaveText("Something happens.");

    await page.getByRole("button", { name: "Edit screenplay details" }).click();
    await logline(page).fill("   \n  ");
    await detailsDialog(page).getByRole("button", { name: "Save details" }).click();
    await expect(page.locator(".document-logline")).toBeHidden();

    await reload(page);
    await expect(page.locator(".document-logline")).toBeHidden();
    await page.getByRole("button", { name: "Edit screenplay details" }).click();
    await expect(logline(page)).toHaveValue("");
  });
});

const sceneScript = [
  { type: "Action", text: "Cold open." },
  { type: "Scene Heading", text: "INT. KITCHEN - DAY" },
  { type: "Action", text: "Kitchen body." },
  { type: "Scene Heading", text: "EXT. GARDEN - DUSK" },
  { type: "Action", text: "Garden body." },
  { type: "Scene Heading", text: "INT. ATTIC - NIGHT" },
  { type: "Action", text: "Attic body." },
];

const rendered = (rows: [string, string][]) => rows.map(([type, text]) => ({ type, text }));
const originalOrder = rendered([
  ["action", "Cold open."],
  ["scene-heading", "INT. KITCHEN - DAY"],
  ["action", "Kitchen body."],
  ["scene-heading", "EXT. GARDEN - DUSK"],
  ["action", "Garden body."],
  ["scene-heading", "INT. ATTIC - NIGHT"],
  ["action", "Attic body."],
]);
const kitchenLast = rendered([
  ["action", "Cold open."],
  ["scene-heading", "EXT. GARDEN - DUSK"],
  ["action", "Garden body."],
  ["scene-heading", "INT. ATTIC - NIGHT"],
  ["action", "Attic body."],
  ["scene-heading", "INT. KITCHEN - DAY"],
  ["action", "Kitchen body."],
]);

/** Imports the three-scene script and shows the Scenes tab, which importing switches away from. */
// #257: the phone rule that hides Share draft also hid every dialog's primary button.
test.describe("Screenplay details dialog at phone width", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: false });

  test("Save details is visible and saves when tapped", async ({ page }) => {
    await openFreshDraft(page);
    await expect(page.getByRole("button", { name: "Share draft" })).toBeHidden();
    await page.getByRole("button", { name: "Edit screenplay details" }).tap();
    await expect(detailsDialog(page)).toBeVisible();

    await logline(page).fill("A courier crosses the city before dawn.");
    const save = detailsDialog(page).getByRole("button", { name: "Save details" });
    await expect(save).toBeVisible();
    await expect(save).toBeInViewport({ ratio: 1 });
    await save.tap();
    await expect(detailsDialog(page)).toBeHidden();

    await reload(page);
    await page.getByRole("button", { name: "Edit screenplay details" }).tap();
    await expect(logline(page)).toHaveValue("A courier crosses the city before dawn.");
  });
});

async function openSceneScript(page: Page) {
  await openFreshDraft(page);
  await importFdx(page, "Scenes.fdx", fdxDocument(sceneScript));
  await expect(titleInput(page)).toHaveValue("Scenes");
  await expect(page.getByRole("navigation", { name: "Scripts" })).toBeVisible();
  await scenesTab(page).click();
  await expect(scenesNav(page).getByRole("button")).toHaveCount(3);
  await expect.poll(() => renderedParagraphs(page)).toEqual(originalOrder);
}

/**
 * Drives the scene list's native drag and drop with synthetic events sharing one DataTransfer,
 * since Playwright's mouse does not start an HTML5 drag. The drop lands on the top or bottom
 * half of `target`. `beforeDrop` runs between the dragover and the drop.
 */
async function dragScene(
  page: Page,
  source: Locator,
  target: Locator,
  half: "top" | "bottom",
  beforeDrop?: () => Promise<void>,
) {
  const dataTransfer = await page.evaluateHandle(() => new DataTransfer());
  const box = await target.boundingBox();
  if (!box) throw new Error("The drop target is not visible");
  const point = {
    clientX: box.x + box.width / 2,
    clientY: box.y + (half === "top" ? box.height * 0.25 : box.height * 0.75),
  };
  await source.dispatchEvent("dragstart", { dataTransfer });
  await target.dispatchEvent("dragover", { dataTransfer, ...point });
  await beforeDrop?.();
  await target.dispatchEvent("drop", { dataTransfer, ...point });
  await source.dispatchEvent("dragend", { dataTransfer });
}

const auditCounts = async (page: Page) => {
  const text = (await auditStamp(page).locator("strong").textContent()) || "";
  const match = text.match(/(\d+)\/(\d+) signatures verified/);
  if (!match) throw new Error(`Unexpected audit stamp: ${text}`);
  return { valid: Number(match[1]), total: Number(match[2]) };
};

test.describe("Scenes panel reordering", () => {
  test.beforeEach(async ({ page }) => {
    await openSceneScript(page);
  });

  test("dragging a scene below the last one moves its heading and body together", async ({
    page,
  }) => {
    await dragScene(
      page,
      sceneButton(page, "INT. KITCHEN - DAY"),
      sceneButton(page, "INT. ATTIC - NIGHT"),
      "bottom",
    );
    await expect.poll(() => renderedParagraphs(page)).toEqual(kitchenLast);
    await expect(scenesNav(page).getByRole("button")).toHaveText([
      /EXT\. GARDEN - DUSK/,
      /INT\. ATTIC - NIGHT/,
      /INT\. KITCHEN - DAY/,
    ]);
  });

  test("the top half of a target drops before it and the bottom half after it", async ({
    page,
  }) => {
    await dragScene(
      page,
      sceneButton(page, "INT. ATTIC - NIGHT"),
      sceneButton(page, "EXT. GARDEN - DUSK"),
      "top",
    );
    await expect(scenesNav(page).getByRole("button")).toHaveText([
      /INT\. KITCHEN - DAY/,
      /INT\. ATTIC - NIGHT/,
      /EXT\. GARDEN - DUSK/,
    ]);

    await dragScene(
      page,
      sceneButton(page, "INT. KITCHEN - DAY"),
      sceneButton(page, "INT. ATTIC - NIGHT"),
      "bottom",
    );
    await expect(scenesNav(page).getByRole("button")).toHaveText([
      /INT\. ATTIC - NIGHT/,
      /INT\. KITCHEN - DAY/,
      /EXT\. GARDEN - DUSK/,
    ]);
    await expect
      .poll(() => renderedParagraphs(page))
      .toEqual(
        rendered([
          ["action", "Cold open."],
          ["scene-heading", "INT. ATTIC - NIGHT"],
          ["action", "Attic body."],
          ["scene-heading", "INT. KITCHEN - DAY"],
          ["action", "Kitchen body."],
          ["scene-heading", "EXT. GARDEN - DUSK"],
          ["action", "Garden body."],
        ]),
      );
  });

  test("undo and redo the move, which persists and adds one verified move signature", async ({
    page,
  }) => {
    await expect.poll(async () => (await auditCounts(page)).total).toBeGreaterThan(0);
    const before = await auditCounts(page);
    expect(before.valid).toBe(before.total);

    await dragScene(
      page,
      sceneButton(page, "INT. KITCHEN - DAY"),
      sceneButton(page, "INT. ATTIC - NIGHT"),
      "bottom",
    );
    await expect.poll(() => renderedParagraphs(page)).toEqual(kitchenLast);
    await expect
      .poll(() => auditCounts(page))
      .toEqual({ valid: before.total + 1, total: before.total + 1 });
    await expect(auditStamp(page).locator(".verified")).toBeVisible();

    await page.getByRole("button", { name: "Undo" }).click();
    await expect.poll(() => renderedParagraphs(page)).toEqual(originalOrder);
    await page.getByRole("button", { name: "Redo" }).click();
    await expect.poll(() => renderedParagraphs(page)).toEqual(kitchenLast);

    await reload(page);
    await expect.poll(() => renderedParagraphs(page)).toEqual(kitchenLast);
    await expect
      .poll(() => auditCounts(page))
      .toEqual({ valid: before.total + 1, total: before.total + 1 });
  });

  test("Escape during a drag cancels it", async ({ page }) => {
    await dragScene(
      page,
      sceneButton(page, "INT. KITCHEN - DAY"),
      sceneButton(page, "INT. ATTIC - NIGHT"),
      "bottom",
      async () => {
        await expect(scenesNav(page).locator(".scene-drop-indicator")).toHaveCount(1);
        await page.keyboard.press("Escape");
        await expect(scenesNav(page).locator(".scene-drop-indicator")).toHaveCount(0);
      },
    );
    await page.waitForTimeout(300);
    expect(await renderedParagraphs(page)).toEqual(originalOrder);
  });

  test("scenes are not draggable while previewing a History version", async ({ page }) => {
    await expect(sceneButton(page, "INT. KITCHEN - DAY")).toHaveAttribute("draggable", "true");
    const savedCard = (version: string) =>
      page
        .locator(".provenance-feed .history-card:not(.history-card--working)")
        .filter({ has: page.locator("strong").getByText(version, { exact: true }) });
    await page.getByRole("tab", { name: /History/ }).click();
    const editor = page.locator(".paragraph-editor").first();
    await editor.focus();
    await page.keyboard.press("ControlOrMeta+s");
    await expect(savedCard("v0")).toBeVisible();
    await editor.click();
    await page.keyboard.type(" Later.");
    await page.keyboard.press("ControlOrMeta+s");
    await expect(savedCard("v1")).toBeVisible();

    await savedCard("v0").click();
    await expect(page.locator(".history-preview-bar")).toBeVisible();

    for (const heading of ["INT. KITCHEN - DAY", "EXT. GARDEN - DUSK", "INT. ATTIC - NIGHT"])
      await expect(sceneButton(page, heading)).toHaveAttribute("draggable", "false");
  });
});
