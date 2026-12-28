import { expect, type Page, test } from "@playwright/test";
import {
  fdxDocument,
  importFdx,
  moveCaretInParagraph,
  openFreshDraft,
  paragraphs,
  renderedParagraphs,
  typeParagraphs,
} from "./helpers";

const title = (page: Page) => page.getByLabel("Screenplay title");
const scriptList = (page: Page) => page.getByRole("navigation", { name: "Scripts" });
const scriptsTab = (page: Page) => page.getByRole("tab", { name: /Scripts/ });
const newScriptDialog = (page: Page) =>
  page.getByRole("dialog", { name: "Start a new screenplay" });
const previewBar = (page: Page) => page.locator(".history-preview-bar");
const texts = async (page: Page) => (await renderedParagraphs(page)).map(({ text }) => text);

/** The titles in the Scripts list, top to bottom, without the New script button. */
const listedTitles = (page: Page) =>
  scriptList(page)
    .locator("button:not(.script-list__new)")
    .evaluateAll((buttons) =>
      buttons.map((button) => {
        const label = button.querySelector("span")?.textContent || "";
        return (button.textContent || "").slice(label.length);
      }),
    );

async function setTitle(page: Page, value: string) {
  await title(page).fill(value);
  await title(page).press("Enter");
  await expect(title(page)).toHaveValue(value);
}

/** Opens the New script dialog from the Scripts tab and fills in the title. */
async function openNewScriptDialog(page: Page, name: string) {
  await scriptsTab(page).click();
  await scriptList(page)
    .getByRole("button", { name: /New script/ })
    .click();
  await expect(newScriptDialog(page)).toBeVisible();
  await page.getByLabel("Title", { exact: true }).fill(name);
}

async function createScript(page: Page, name: string) {
  await openNewScriptDialog(page, name);
  await page.getByRole("button", { name: "Create blank script" }).click();
  await expect(newScriptDialog(page)).toBeHidden();
  await expect(title(page)).toHaveValue(name);
  await expect(paragraphs(page).first()).toBeVisible();
}

async function switchTo(page: Page, name: string) {
  await scriptsTab(page).click();
  await scriptList(page).getByRole("button", { name, exact: false }).click();
  await expect(title(page)).toHaveValue(name);
  await expect(paragraphs(page).first()).toBeVisible();
}

/** Waits out the edit commit debounce so typed text is saved before a reload or switch. */
const settle = (page: Page) => page.waitForTimeout(600);

const SCRIPTS = {
  Alpha: ["INT. ALPHA HOUSE - DAY", "Alpha walks in."],
  Beta: ["EXT. BETA FIELD - NIGHT", "Beta runs.", "Beta stops."],
  Gamma: ["INT. GAMMA LAB - DAWN"],
} as const;

/** Titles the fresh draft Alpha, then creates Beta and Gamma, each with its own paragraphs. */
async function threeScripts(page: Page) {
  await setTitle(page, "Alpha");
  await typeParagraphs(page, [...SCRIPTS.Alpha]);
  await settle(page);
  for (const name of ["Beta", "Gamma"] as const) {
    await createScript(page, name);
    await typeParagraphs(page, [...SCRIPTS[name]]);
    await settle(page);
  }
}

async function expectScript(page: Page, name: keyof typeof SCRIPTS) {
  await expect(title(page)).toHaveValue(name);
  await expect.poll(() => texts(page)).toEqual(SCRIPTS[name]);
}

test.beforeEach(async ({ page }) => {
  await openFreshDraft(page);
});

test("each script keeps its own title and paragraphs across switches and a reload", async ({
  page,
}) => {
  await threeScripts(page);
  await expectScript(page, "Gamma");

  await switchTo(page, "Alpha");
  await expectScript(page, "Alpha");
  await switchTo(page, "Beta");
  await expectScript(page, "Beta");
  await switchTo(page, "Alpha");
  await expectScript(page, "Alpha");

  await page.reload();
  await expect(paragraphs(page).first()).toBeVisible();
  await expectScript(page, "Alpha");
  await switchTo(page, "Beta");
  await expectScript(page, "Beta");
  await switchTo(page, "Gamma");
  await expectScript(page, "Gamma");
  await switchTo(page, "Alpha");
  await expectScript(page, "Alpha");
});

test("the Scripts list shows the most recently opened script first", async ({ page }) => {
  await threeScripts(page);
  await scriptsTab(page).click();
  await expect.poll(() => listedTitles(page)).toEqual(["Gamma", "Beta", "Alpha"]);

  await switchTo(page, "Alpha");
  await expect.poll(() => listedTitles(page)).toEqual(["Alpha", "Gamma", "Beta"]);
  await switchTo(page, "Beta");
  await expect.poll(() => listedTitles(page)).toEqual(["Beta", "Alpha", "Gamma"]);

  await page.reload();
  await expect(paragraphs(page).first()).toBeVisible();
  await scriptsTab(page).click();
  await expect.poll(() => listedTitles(page)).toEqual(["Beta", "Alpha", "Gamma"]);
});

/** Each listed script's badge and title text boxes, measured from their text rather than their grid cells. */
const listedScriptBoxes = (page: Page) =>
  scriptList(page)
    .locator("button:not(.script-list__new)")
    .evaluateAll((buttons) =>
      buttons.map((button) => {
        const range = document.createRange();
        range.selectNodeContents(button.querySelector("span") as HTMLElement);
        const badge = range.getBoundingClientRect();
        const textNodes = [...button.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE);
        range.setStartBefore(textNodes[0]);
        range.setEndAfter(textNodes[textNodes.length - 1]);
        const text = range.getBoundingClientRect();
        const box = button.getBoundingClientRect();
        const padding = Number.parseFloat(getComputedStyle(button).paddingRight);
        return {
          badgeRight: badge.right,
          titleLeft: text.left,
          titleRight: text.right,
          contentRight: box.right - padding,
        };
      }),
    );

test("the Scripts list keeps each badge beside its title and long titles inside the panel", async ({
  page,
}) => {
  const longTitle = `${"W".repeat(40)}Supercalifragilisticexpialidocious`;
  await setTitle(page, "Alpha");
  await createScript(page, longTitle);
  await createScript(page, "Beta");
  await scriptsTab(page).click();
  await expect.poll(() => listedTitles(page)).toEqual(["Beta", longTitle, "Alpha"]);

  const boxes = await listedScriptBoxes(page);
  for (const { badgeRight, titleLeft, titleRight, contentRight } of boxes) {
    expect(badgeRight).toBeLessThan(titleLeft);
    expect(titleRight).toBeLessThanOrEqual(contentRight + 0.5);
  }
  const overflow = await scriptList(page).evaluate((nav) => nav.scrollWidth - nav.clientWidth);
  expect(overflow).toBe(0);
});

test.describe("New script dialog", () => {
  test("Enter in the title field creates the script", async ({ page }) => {
    await openNewScriptDialog(page, "From Enter");
    await page.getByLabel("Title", { exact: true }).press("Enter");
    await expect(newScriptDialog(page)).toBeHidden();
    await expect(title(page)).toHaveValue("From Enter");
    await expect.poll(() => listedTitles(page)).toEqual(["From Enter", "Untitled screenplay"]);
  });

  test("Escape cancels without creating a script", async ({ page }) => {
    await setTitle(page, "Original");
    await scriptsTab(page).click();
    await expect.poll(() => listedTitles(page)).toEqual(["Original"]);

    await openNewScriptDialog(page, "Never created");
    await page.keyboard.press("Escape");
    await expect(newScriptDialog(page)).toBeHidden();
    await expect(title(page)).toHaveValue("Original");
    await expect.poll(() => listedTitles(page)).toEqual(["Original"]);

    await page.reload();
    await expect(paragraphs(page).first()).toBeVisible();
    await scriptsTab(page).click();
    await expect.poll(() => listedTitles(page)).toEqual(["Original"]);
  });

  test("a whitespace title becomes Untitled screenplay", async ({ page }) => {
    await setTitle(page, "Original");
    await openNewScriptDialog(page, "   ");
    await page.getByRole("button", { name: "Create blank script" }).click();
    await expect(newScriptDialog(page)).toBeHidden();
    await expect(title(page)).toHaveValue("Untitled screenplay");
    await expect.poll(() => listedTitles(page)).toEqual(["Untitled screenplay", "Original"]);
  });

  test("double-clicking Create blank script creates exactly one script", async ({ page }) => {
    await setTitle(page, "Original");
    await openNewScriptDialog(page, "Clicked twice");
    await page.getByRole("button", { name: "Create blank script" }).dblclick();
    await expect(title(page)).toHaveValue("Clicked twice");
    await settle(page);
    await expect.poll(() => listedTitles(page)).toEqual(["Clicked twice", "Original"]);
  });

  test("pressing Enter twice creates exactly one script", async ({ page }) => {
    await setTitle(page, "Original");
    await openNewScriptDialog(page, "Entered twice");
    const input = page.getByLabel("Title", { exact: true });
    await input.press("Enter");
    await page.keyboard.press("Enter");
    await expect(title(page)).toHaveValue("Entered twice");
    await settle(page);
    await expect.poll(() => listedTitles(page)).toEqual(["Entered twice", "Original"]);
  });
});

test.describe("starting a script while previewing a version", () => {
  /** Saves v0 of a one-line script titled First, extends the line, and previews v0. */
  async function previewFirstScript(page: Page) {
    await page.clock.install();
    await page.reload();
    await expect(paragraphs(page).first()).toBeVisible();
    await setTitle(page, "First");
    await typeParagraphs(page, ["Saved line"]);
    await paragraphs(page).locator(".paragraph-editor").first().focus();
    await page.keyboard.press("ControlOrMeta+s");
    await page.getByRole("tab", { name: /History/ }).click();
    const v0 = page
      .locator(".provenance-feed .history-card:not(.history-card--working)")
      .filter({ has: page.locator("strong").getByText("v0", { exact: true }) });
    await expect(v0).toBeVisible();
    await page.locator(".paragraph-editor").first().click();
    await moveCaretInParagraph(page, "end");
    await page.keyboard.type(" and more");
    await settle(page);
    await v0.click();
    await expect(previewBar(page)).toContainText("Viewing v0");
  }

  /** The new script is open for editing, and First reopens in normal mode with its live text. */
  async function expectLeftPreview(page: Page, name: string) {
    await expect(title(page)).toHaveValue(name);
    await expect(previewBar(page)).toBeHidden();
    const editor = page.locator(".paragraph-editor").first();
    await editor.click();
    await moveCaretInParagraph(page, "end");
    await page.keyboard.type(" typed after preview");
    await expect.poll(async () => (await texts(page)).join("\n")).toContain("typed after preview");
    await settle(page);

    await switchTo(page, "First");
    await expect(previewBar(page)).toBeHidden();
    await expect.poll(() => texts(page)).toEqual(["Saved line and more"]);
    await page.locator(".paragraph-editor").first().click();
    await moveCaretInParagraph(page, "end");
    await page.keyboard.type("!");
    await expect.poll(() => texts(page)).toEqual(["Saved line and more!"]);
  }

  test("toolbar New script leaves the preview", async ({ page }) => {
    await previewFirstScript(page);
    await page.locator(".topbar").getByRole("button", { name: "New script" }).click();
    await page.getByLabel("Title", { exact: true }).fill("Second");
    await page.getByRole("button", { name: "Create blank script" }).click();
    await expectLeftPreview(page, "Second");
  });

  test("Import FDX leaves the preview", async ({ page }) => {
    await previewFirstScript(page);
    await importFdx(
      page,
      "Imported.fdx",
      fdxDocument([{ type: "Action", text: "From the file." }]),
    );
    await expect.poll(() => texts(page)).toEqual(["From the file."]);
    await expectLeftPreview(page, "Imported");
  });
});

test("two tabs typing into one script both keep their edits after a reload", async ({
  page,
  context,
}) => {
  await setTitle(page, "Shared tabs");
  await typeParagraphs(page, ["INT. TAB ONE - DAY"]);
  await settle(page);

  const second = await context.newPage();
  await second.goto("/");
  await expect(title(second)).toHaveValue("Shared tabs");
  await expect.poll(() => texts(second)).toEqual(["INT. TAB ONE - DAY"]);

  // Each tab adds its own paragraph to the end of the script it opened.
  for (const [tab, line] of [
    [page, "Typed in the first tab."],
    [second, "Typed in the second tab."],
  ] as const) {
    await tab.locator(".paragraph-editor").last().click();
    await moveCaretInParagraph(tab, "end");
    await tab.keyboard.press("Enter");
    await tab.keyboard.type(line);
    await settle(tab);
  }

  for (const tab of [page, second]) {
    await tab.reload();
    await expect(paragraphs(tab).first()).toBeVisible();
    await expect.poll(async () => (await texts(tab))[0]).toBe("INT. TAB ONE - DAY");
    await expect
      .poll(async () => (await texts(tab)).slice(1).sort())
      .toEqual(["Typed in the first tab.", "Typed in the second tab."]);
  }
});
