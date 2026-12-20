import { expect, type Page, test } from "@playwright/test";
import {
  addNote,
  dragScene,
  type FdxParagraph,
  fdxDocument,
  importFdx,
  openFreshDraft,
  paragraphs,
  renderedParagraphs,
} from "./helpers";
import { previewVersion, saveWithShortcut, typeInParagraph } from "./history";

const SCENE_COUNT = 20;
const heading = (scene: number) => `INT. ROOM ${scene} - DAY`;
const PREAMBLE = "Before the first scene.";

const scenesTab = (page: Page) => page.getByRole("tab", { name: /Scenes/ });
const scenesNav = (page: Page) => page.getByRole("navigation", { name: "Scenes" });
const sceneButtons = (page: Page) => scenesNav(page).getByRole("button");
/** Scene buttons are named "NN HEADING", so match the heading at the end of the name. */
const sceneButton = (page: Page, label: string) =>
  scenesNav(page).getByRole("button", { name: new RegExp(`^\\d+\\s*${escapeRegExp(label)}$`) });
const modes = (page: Page) => page.getByRole("tablist", { name: "Mode" });
const notesTab = (page: Page) => page.getByRole("tab", { name: /^Notes/ });
const editorText = (page: Page, index: number) =>
  paragraphs(page).nth(index).locator(".paragraph-editor");

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Twenty scenes of a heading and six Action lines, optionally after an Action preamble. */
function sceneScript(preamble = false): FdxParagraph[] {
  const script: FdxParagraph[] = preamble ? [{ type: "Action", text: PREAMBLE }] : [];
  for (let scene = 1; scene <= SCENE_COUNT; scene++) {
    script.push({ type: "Scene Heading", text: heading(scene) });
    for (let line = 1; line <= 6; line++)
      script.push({ type: "Action", text: `Room ${scene} line ${line}.` });
  }
  return script;
}

/** Imports the script and shows the Scenes tab, which importing switches away from. */
async function openSceneScript(page: Page, preamble = false) {
  await openFreshDraft(page);
  await importFdx(page, "Scenes.fdx", fdxDocument(sceneScript(preamble)));
  await expect(page.getByRole("navigation", { name: "Scripts" })).toBeVisible();
  await scenesTab(page).click();
  await expect(sceneButtons(page)).toHaveCount(SCENE_COUNT);
  await expect(scenesTab(page)).toContainText(String(SCENE_COUNT));
}

/** Maps each scene heading's text to its paragraph id, read from the Write view. */
function headingIds(page: Page) {
  return page
    .locator(".paragraph-scene-heading[data-paragraph-id]")
    .evaluateAll((elements) =>
      Object.fromEntries(
        elements.map((element) => [
          element.querySelector(".paragraph-editor")?.textContent || "",
          element.getAttribute("data-paragraph-id") || "",
        ]),
      ),
    );
}

const paragraphById = (page: Page, id: string) => page.locator(`[id="paragraph-${id}"]`);

/** Picks scenes 18, 2, and 11 from the list and checks each heading scrolls into view. */
async function expectPicksScroll(page: Page, ids: Record<string, string>) {
  for (const scene of [18, 2, 11]) {
    await sceneButton(page, heading(scene)).click();
    await expect(paragraphById(page, ids[heading(scene)])).toBeInViewport();
  }
}

/** The scene headings in script order. */
async function headingOrder(page: Page) {
  return (await renderedParagraphs(page))
    .filter(({ type }) => type === "scene-heading")
    .map(({ text }) => text);
}

const headings = (scenes: number[]) => scenes.map(heading);
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => from + index);

/** Waits past the edit commit debounce, reloads, and shows the Scenes tab again. */
async function reload(page: Page) {
  await page.waitForTimeout(600);
  await page.reload();
  await expect(paragraphs(page).first()).toBeVisible();
  await scenesTab(page).click();
}

test.describe("Scenes list picking", () => {
  test.beforeEach(async ({ page }) => {
    await openSceneScript(page);
  });

  test("picking a scene scrolls to it in Paged view, Single page, Annotate, and History preview", async ({
    page,
  }) => {
    const ids = await headingIds(page);
    expect(Object.keys(ids)).toHaveLength(SCENE_COUNT);

    await test.step("Paged view", () => expectPicksScroll(page, ids));

    await test.step("Single page", async () => {
      await page.getByRole("button", { name: "Single page" }).click();
      await expect(page.getByRole("button", { name: "Paged view" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await expectPicksScroll(page, ids);
      await page.getByRole("button", { name: "Paged view" }).click();
    });

    await test.step("Annotate", async () => {
      await modes(page).getByRole("tab", { name: "Annotate" }).click();
      await expect(page.locator(".annotation-selectable").first()).toBeVisible();
      await expectPicksScroll(page, ids);
      await modes(page).getByRole("tab", { name: "Write" }).click();
    });

    await test.step("History preview", async () => {
      await page.getByRole("tab", { name: /History/ }).click();
      await saveWithShortcut(page, "v0");
      await typeInParagraph(page, 0, " LATER");
      await saveWithShortcut(page, "v1");
      await previewVersion(page, "v0");
      await scenesTab(page).click();
      await expect(sceneButton(page, heading(1))).toBeVisible();
      await expectPicksScroll(page, ids);
    });
  });

  test("Enter on a focused scene scrolls to it", async ({ page }) => {
    const ids = await headingIds(page);
    for (const scene of [18, 2, 11]) {
      await sceneButton(page, heading(scene)).focus();
      await page.keyboard.press("Enter");
      await expect(paragraphById(page, ids[heading(scene)])).toBeInViewport();
    }
  });

  // Picking a scene leaves focus in the list, so typing goes nowhere: #363.
  test.fixme("typing after a keyboard pick edits the start of that scene heading", async ({
    page,
  }) => {
    await sceneButton(page, heading(12)).focus();
    await page.keyboard.press("Enter");
    await page.keyboard.type("ZZZ");
    await expect(
      paragraphs(page).filter({ has: page.getByText(`ZZZ${heading(12)}`, { exact: true }) }),
    ).toHaveCount(1);
  });

  // Scenes can only be reordered by dragging: #363.
  test.fixme("a focused scene moves up with Alt+ArrowUp", async ({ page }) => {
    await sceneButton(page, heading(3)).focus();
    await page.keyboard.press("Alt+ArrowUp");
    await expect.poll(() => headingOrder(page)).toEqual(headings([1, 3, 2, ...range(4, 20)]));
    await expect(sceneButton(page, heading(3))).toBeFocused();
  });
});

test.describe("Scenes list labels", () => {
  test.beforeEach(async ({ page }) => {
    await openSceneScript(page);
  });

  test("a cleared heading shows Untitled scene and a new heading adds an entry, both after a reload", async ({
    page,
  }) => {
    const ids = await headingIds(page);
    const cleared = ids[heading(5)];
    const fifthHeading = paragraphById(page, cleared).locator(".paragraph-editor");
    await fifthHeading.click();
    await fifthHeading.evaluate((editor) => {
      const selection = window.getSelection() as Selection;
      const contents = document.createRange();
      contents.selectNodeContents(editor);
      selection.removeAllRanges();
      selection.addRange(contents);
    });
    await page.keyboard.press("Backspace");
    await expect(fifthHeading).toHaveText("");
    await expect(sceneButtons(page).nth(4)).toHaveText(/^05\s*Untitled scene$/);

    // Scene 9's third Action line becomes a new heading between scenes 9 and 10.
    const actionIndex = (await renderedParagraphs(page)).findIndex(
      ({ text }) => text === "Room 9 line 3.",
    );
    await paragraphs(page)
      .nth(actionIndex)
      .locator("select.element-type-select")
      .selectOption("scene-heading");
    await expect(sceneButtons(page)).toHaveCount(SCENE_COUNT + 1);
    await expect(scenesTab(page)).toContainText(String(SCENE_COUNT + 1));
    await expect(sceneButtons(page).nth(9)).toHaveText(/^10\s*Room 9 line 3\.$/);
    await expect(sceneButtons(page).nth(10)).toHaveText(
      new RegExp(`^11\\s*${escapeRegExp(heading(10))}$`),
    );

    await sceneButton(page, heading(20)).click();
    await sceneButton(page, "Untitled scene").click();
    await expect(paragraphById(page, cleared)).toBeInViewport();

    await reload(page);
    await expect(sceneButtons(page)).toHaveCount(SCENE_COUNT + 1);
    await expect(scenesTab(page)).toContainText(String(SCENE_COUNT + 1));
    await expect(sceneButtons(page).nth(4)).toHaveText(/^05\s*Untitled scene$/);
    await expect(sceneButtons(page).nth(9)).toHaveText(/^10\s*Room 9 line 3\.$/);
    await expect(editorText(page, actionIndex)).toHaveText("Room 9 line 3.");
    await expect(paragraphs(page).nth(actionIndex)).toHaveClass(/paragraph-scene-heading/);
  });
});

test.describe("Scenes list moves", () => {
  test("the preamble stays first and a drop on the last scene's bottom half moves to the end", async ({
    page,
  }) => {
    await openSceneScript(page, true);
    await expect(editorText(page, 0)).toHaveText(PREAMBLE);

    await dragScene(page, sceneButton(page, heading(20)), sceneButton(page, heading(1)), "top");
    await expect.poll(() => headingOrder(page)).toEqual(headings([20, ...range(1, 19)]));
    await expect(editorText(page, 0)).toHaveText(PREAMBLE);
    await expect(editorText(page, 1)).toHaveText(heading(20));

    await dragScene(page, sceneButton(page, heading(1)), sceneButton(page, heading(19)), "bottom");
    const moved = headings([20, ...range(2, 19), 1]);
    await expect.poll(() => headingOrder(page)).toEqual(moved);
    await expect(sceneButtons(page).last()).toHaveText(new RegExp(`${escapeRegExp(heading(1))}$`));
    const lastLines = (await renderedParagraphs(page)).slice(-7).map(({ text }) => text);
    expect(lastLines).toEqual([heading(1), ...range(1, 6).map((line) => `Room 1 line ${line}.`)]);

    await reload(page);
    await expect.poll(() => headingOrder(page)).toEqual(moved);
    await expect(editorText(page, 0)).toHaveText(PREAMBLE);
  });

  test("undoing a move keeps notes added before it, also after a reload", async ({ page }) => {
    await openSceneScript(page);
    await addNote(page, "First note", 0);
    await addNote(page, "Second note", 1);
    await expect(notesTab(page)).toContainText("2");
    // Edits within the 500 ms undo capture window merge into the note's undo step.
    await page.waitForTimeout(700);
    await scenesTab(page).click();

    await dragScene(page, sceneButton(page, heading(3)), sceneButton(page, heading(1)), "top");
    await expect.poll(() => headingOrder(page)).toEqual(headings([3, 1, 2, ...range(4, 20)]));

    await page.getByRole("button", { name: "Undo" }).click();
    await expect.poll(() => headingOrder(page)).toEqual(headings(range(1, 20)));
    await expect(notesTab(page)).toContainText("2");

    await reload(page);
    await expect.poll(() => headingOrder(page)).toEqual(headings(range(1, 20)));
    await expect(notesTab(page)).toContainText("2");
  });
});
