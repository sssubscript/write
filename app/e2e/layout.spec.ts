import { expect, type Locator, type Page, test } from "@playwright/test";
import { fdxDocument, importFdx, openFreshDraft, paragraphs } from "./helpers";

const shell = (page: Page) => page.locator(".app-shell");
const leftToggle = (page: Page) => page.getByRole("button", { name: /^(Hide|Show) left panel$/ });
const rightToggle = (page: Page) => page.getByRole("button", { name: /^(Hide|Show) right panel$/ });
const scenePanel = (page: Page) => page.locator(".scene-panel");
const scenesNav = (page: Page) => page.getByRole("navigation", { name: "Scenes" });
const sceneButton = (page: Page, heading: string) =>
  scenesNav(page).getByRole("button").filter({ hasText: heading });
const detailsDialog = (page: Page) => page.getByRole("dialog", { name: "Screenplay details" });
const elementButton = (page: Page) => page.getByRole("button", { name: "＋ Element" });
const documentMenu = (page: Page) => page.getByRole("button", { name: "Document menu" });

const LOGLINE = "A sheriff hunts the outlaw who raised him.";

const desktop = { width: 1440, height: 900 };
const phone = { width: 390, height: 844 };

/** Waits past the panel-preference and edit debounce, reloads, and waits for the editor. */
async function reload(page: Page) {
  await page.waitForTimeout(600);
  await page.reload();
  await expect(paragraphs(page).first()).toBeVisible();
}

async function saveLogline(page: Page) {
  await page.getByRole("button", { name: "Edit screenplay details" }).click();
  await detailsDialog(page).getByLabel("Logline").fill(LOGLINE);
  await detailsDialog(page).getByRole("button", { name: "Save details" }).click();
  await expect(detailsDialog(page)).toBeHidden();
}

/** Imports a script with several scenes, so the scenes drawer has entries to pick. */
async function importScenes(page: Page, count: number) {
  const content = Array.from({ length: count }, (_, index) => [
    { type: "Scene Heading", text: `INT. ROOM ${index + 1} - DAY` },
    ...Array.from({ length: 6 }, (_, line) => ({
      type: "Action",
      text: `Scene ${index + 1}, beat ${line + 1}. Something happens that takes a full line or two to describe on the page.`,
    })),
  ]).flat();
  await importFdx(page, "scenes.fdx", fdxDocument(content));
  // The closed drawer is out of the accessibility tree, so check the imported page instead.
  await expect(paragraphs(page).filter({ hasText: `INT. ROOM ${count} - DAY` })).toHaveCount(1);
}

const horizontalOverflow = (page: Page) =>
  page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));

async function expectInsideViewport(page: Page, locator: Locator) {
  const box = await locator.boundingBox();
  const viewport = page.viewportSize();
  if (!box || !viewport) throw new Error("No bounding box or viewport");
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
}

test.describe("panel toggles on desktop", () => {
  test.use({ viewport: desktop, hasTouch: false, isMobile: false });

  test.beforeEach(async ({ page }) => {
    await openFreshDraft(page);
  });

  test("Hide and Show left panel collapse the scenes panel and persist across reload", async ({
    page,
  }) => {
    await expect(shell(page)).not.toHaveClass(/is-scenes-collapsed/);
    await expect(leftToggle(page)).toHaveAccessibleName("Hide left panel");
    await expect(leftToggle(page)).toHaveAttribute("aria-pressed", "false");

    await leftToggle(page).click();
    await expect(shell(page)).toHaveClass(/is-scenes-collapsed/);
    await expect(shell(page)).not.toHaveClass(/is-notes-collapsed/);
    await expect(leftToggle(page)).toHaveAccessibleName("Show left panel");
    await expect(leftToggle(page)).toHaveAttribute("aria-pressed", "true");
    await expect(leftToggle(page)).toHaveAttribute("title", "Show left panel");

    await reload(page);
    await expect(shell(page)).toHaveClass(/is-scenes-collapsed/);
    await expect(leftToggle(page)).toHaveAccessibleName("Show left panel");

    await leftToggle(page).click();
    await expect(shell(page)).not.toHaveClass(/is-scenes-collapsed/);
    await expect(leftToggle(page)).toHaveAccessibleName("Hide left panel");
    await expect(leftToggle(page)).toHaveAttribute("aria-pressed", "false");

    await reload(page);
    await expect(shell(page)).not.toHaveClass(/is-scenes-collapsed/);
  });

  test("Hide and Show right panel collapse the notes panel and persist across reload", async ({
    page,
  }) => {
    await expect(shell(page)).not.toHaveClass(/is-notes-collapsed/);
    await expect(rightToggle(page)).toHaveAccessibleName("Hide right panel");
    await expect(rightToggle(page)).toHaveAttribute("aria-pressed", "false");

    await rightToggle(page).click();
    await expect(shell(page)).toHaveClass(/is-notes-collapsed/);
    await expect(shell(page)).not.toHaveClass(/is-scenes-collapsed/);
    await expect(rightToggle(page)).toHaveAccessibleName("Show right panel");
    await expect(rightToggle(page)).toHaveAttribute("aria-pressed", "true");

    await reload(page);
    await expect(shell(page)).toHaveClass(/is-notes-collapsed/);
    await expect(rightToggle(page)).toHaveAccessibleName("Show right panel");

    await rightToggle(page).click();
    await expect(shell(page)).not.toHaveClass(/is-notes-collapsed/);
    await expect(rightToggle(page)).toHaveAttribute("aria-pressed", "false");

    await reload(page);
    await expect(shell(page)).not.toHaveClass(/is-notes-collapsed/);
  });
});

test.describe("responsive breakpoints", () => {
  test.use({ viewport: desktop, hasTouch: false, isMobile: false });

  // Each row lists what is visible at that width; the breakpoints come from styles.css.
  const breakpoints = [
    {
      width: 1440,
      logline: true,
      wordmark: true,
      importFdx: true,
      menu: true,
      provenance: true,
      newScript: true,
      share: true,
    },
    {
      width: 1400,
      logline: false,
      wordmark: true,
      importFdx: true,
      menu: true,
      provenance: true,
      newScript: true,
      share: true,
    },
    {
      width: 1180,
      logline: false,
      wordmark: false,
      importFdx: true,
      menu: true,
      provenance: true,
      newScript: true,
      share: true,
    },
    {
      width: 760,
      logline: false,
      wordmark: false,
      importFdx: false,
      menu: true,
      provenance: false,
      newScript: true,
      share: true,
    },
    {
      width: 560,
      logline: false,
      wordmark: false,
      importFdx: false,
      menu: true,
      provenance: false,
      newScript: false,
      share: true,
    },
    {
      width: 420,
      logline: false,
      wordmark: false,
      importFdx: false,
      menu: true,
      provenance: false,
      newScript: false,
      share: false,
    },
  ];

  test("each breakpoint shows and hides the documented chrome without horizontal scroll", async ({
    page,
  }) => {
    await openFreshDraft(page);
    await saveLogline(page);

    for (const row of breakpoints) {
      await test.step(`${row.width}px`, async () => {
        await page.setViewportSize({ width: row.width, height: 900 });
        const visibility: [Locator, boolean][] = [
          [page.locator(".document-logline"), row.logline],
          [page.locator(".wordmark-logo"), row.wordmark],
          [page.getByRole("button", { name: "Import FDX" }), row.importFdx],
          [documentMenu(page), row.menu],
          [page.getByRole("button", { name: "New script" }), row.newScript],
          [page.getByRole("button", { name: "Share draft" }), row.share],
        ];
        for (const [locator, visible] of visibility) {
          if (visible) await expect(locator).toBeVisible();
          else await expect(locator).toBeHidden();
        }
        // At phone widths the notes panel is a closed drawer off the right edge.
        const notes = expect(page.locator(".provenance-panel"));
        if (row.provenance) await notes.toBeInViewport();
        else await notes.not.toBeInViewport();
        await expect(rightToggle(page)).toBeVisible();
        const { scrollWidth, innerWidth } = await horizontalOverflow(page);
        expect(scrollWidth).toBe(innerWidth);
      });
    }
  });

  test("the page does not scroll horizontally at 390px", async ({ page }) => {
    await openFreshDraft(page);
    await saveLogline(page);
    await page.setViewportSize(phone);
    await expect
      .poll(() => horizontalOverflow(page))
      .toEqual({ scrollWidth: 390, innerWidth: 390 });
  });
});

test.describe("dialogs at 390px", () => {
  test.use({ viewport: phone, hasTouch: false, isMobile: false });

  // Waits on #257: the `.share-button` rule at 420px also hides dialog primary buttons.
  test.fixme("screenplay details can be saved", async ({ page }) => {
    await openFreshDraft(page);
    await saveLogline(page);
    await expect(page.locator(".document-title")).toBeVisible();
  });
});

test.describe("toolstrip at 390px", () => {
  test.use({ viewport: phone, hasTouch: false, isMobile: false });

  test.beforeEach(async ({ page }) => {
    await openFreshDraft(page);
  });

  test("the toolstrip scrolls horizontally instead of widening the page", async ({ page }) => {
    const toolstrip = page.locator(".toolstrip");
    const size = await toolstrip.evaluate((element) => ({
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
    }));
    expect(size.scrollWidth).toBeGreaterThan(size.clientWidth);
    await toolstrip.evaluate((element) => {
      element.scrollLeft = element.scrollWidth;
    });
    await expect.poll(() => toolstrip.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
    expect((await horizontalOverflow(page)).scrollWidth).toBe(390);
  });

  test("the ＋ Element menu opens fully inside the viewport", async ({ page }) => {
    await paragraphs(page).first().locator(".paragraph-editor").click();
    await elementButton(page).click();
    const menu = page.getByRole("menu");
    await expect(menu.getByRole("menuitem", { name: "General" })).toBeVisible();
    await expectInsideViewport(page, menu);
  });
});

test.describe("features at 390px", () => {
  test.use({ viewport: phone, hasTouch: true, isMobile: true });

  test.beforeEach(async ({ page }) => {
    await openFreshDraft(page);
  });

  test("Notes and History can be reached by tapping", async ({ page }) => {
    await page.getByRole("button", { name: "Show right panel" }).tap();
    await page.getByRole("tab", { name: /Notes/ }).tap();
    await expect(page.getByRole("tab", { name: /Notes/ })).toHaveAttribute("aria-selected", "true");
    await page.getByRole("tab", { name: /History/ }).tap();
    await expect(page.getByRole("tab", { name: /History/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page.getByRole("button", { name: "Save signed version" })).toBeInViewport();
  });

  test("export, save version, and import can be reached by tapping", async ({ page }) => {
    await documentMenu(page).tap();
    await expect(page.getByRole("menuitem", { name: "Export Final Draft" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Save version" })).toBeVisible();

    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("menuitem", { name: "Import FDX" }).tap();
    await chooser;
  });

  test("Share can be reached by tapping", async ({ page }) => {
    await documentMenu(page).tap();
    await page.getByRole("menuitem", { name: "Share draft" }).tap();
    await expect(page.getByRole("dialog")).toBeVisible();
  });
});

test.describe("element-type select on touch", () => {
  test.use({ viewport: phone, hasTouch: true, isMobile: true });

  // Waits on #246: the select sits over the paragraph's text and a tap lands in the text.
  test.fixme("tapping the active paragraph's select opens it without moving the caret into the text", async ({
    page,
  }) => {
    await openFreshDraft(page);
    const paragraph = paragraphs(page).first();
    await paragraph.locator(".paragraph-editor").tap();
    await page.keyboard.type("Mara walks in.");
    const select = paragraph.locator("select.element-type-select");
    await expect(select).toBeVisible();

    const [selectBox, textBox] = await Promise.all([
      select.boundingBox(),
      paragraph.locator(".paragraph-editor").boundingBox(),
    ]);
    if (!selectBox || !textBox) throw new Error("No bounding box");
    const overlaps =
      selectBox.x < textBox.x + textBox.width &&
      textBox.x < selectBox.x + selectBox.width &&
      selectBox.y < textBox.y + textBox.height &&
      textBox.y < selectBox.y + selectBox.height;
    expect(overlaps).toBe(false);

    await select.tap();
    await expect(select).toBeFocused();
  });
});

test.describe("phone scenes drawer", () => {
  test.use({ viewport: phone, hasTouch: true, isMobile: true });

  test.beforeEach(async ({ page }) => {
    await openFreshDraft(page);
    await importScenes(page, 4);
  });

  async function openDrawer(page: Page) {
    await expect(shell(page)).toHaveClass(/is-scenes-collapsed/);
    await leftToggle(page).tap();
    await expect(shell(page)).not.toHaveClass(/is-scenes-collapsed/);
    await expect(scenePanel(page)).toBeInViewport();
  }

  test("the drawer starts closed at phone width and opens from the left panel button", async ({
    page,
  }) => {
    await openDrawer(page);
    await leftToggle(page).tap();
    await expect(shell(page)).toHaveClass(/is-scenes-collapsed/);
  });

  // Waits on #247: the drawer stays open over the script.
  test.fixme("picking a scene closes the drawer and leaves the scene heading visible", async ({
    page,
  }) => {
    await openDrawer(page);
    // Importing leaves the drawer on the Scripts tab.
    await page.getByRole("tab", { name: /Scenes/ }).tap();
    await sceneButton(page, "INT. ROOM 4 - DAY").tap();
    await expect(shell(page)).toHaveClass(/is-scenes-collapsed/);
    await expect(
      page.locator(".paragraph-editor").filter({ hasText: "INT. ROOM 4 - DAY" }),
    ).toBeInViewport();
  });

  test.fixme("tapping outside the drawer closes it", async ({ page }) => {
    await openDrawer(page);
    await page.touchscreen.tap(340, 400);
    await expect(shell(page)).toHaveClass(/is-scenes-collapsed/);
  });

  test.fixme("Escape closes the drawer", async ({ page }) => {
    await openDrawer(page);
    await page.keyboard.press("Escape");
    await expect(shell(page)).toHaveClass(/is-scenes-collapsed/);
  });

  test.fixme("reloading at phone width opens with the drawer closed", async ({ page }) => {
    await openDrawer(page);
    await reload(page);
    await expect(shell(page)).toHaveClass(/is-scenes-collapsed/);
  });
});

test.describe("resize persistence", () => {
  test.use({ viewport: { width: 1280, height: 800 }, hasTouch: false, isMobile: false });

  // Waits on #248: narrowing to phone width overwrites the saved left-panel preference.
  test.fixme("1280 → 390 → 1280 keeps the left panel as the user last set it", async ({ page }) => {
    await openFreshDraft(page);
    await expect(shell(page)).not.toHaveClass(/is-scenes-collapsed/);

    await page.setViewportSize(phone);
    await expect(shell(page)).toHaveClass(/is-scenes-collapsed/);
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(shell(page)).not.toHaveClass(/is-scenes-collapsed/);
    await reload(page);
    await expect(shell(page)).not.toHaveClass(/is-scenes-collapsed/);

    await leftToggle(page).click();
    await expect(shell(page)).toHaveClass(/is-scenes-collapsed/);
    await page.setViewportSize(phone);
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(shell(page)).toHaveClass(/is-scenes-collapsed/);
    await reload(page);
    await expect(shell(page)).toHaveClass(/is-scenes-collapsed/);
  });
});
