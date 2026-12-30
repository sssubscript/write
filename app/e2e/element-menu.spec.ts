import { expect, type Page, test } from "@playwright/test";
import {
  expectParagraphsSaved,
  moveCaretInParagraph,
  openFreshDraft,
  paragraphs,
  renderedParagraphs,
  typeParagraphs,
} from "./helpers";

// The ＋ Element menu items in order, with the type each one inserts.
const elementTypes = [
  { label: "Scene heading", type: "scene-heading" },
  { label: "Action", type: "action" },
  { label: "Character", type: "character" },
  { label: "Dialogue", type: "dialogue" },
  { label: "Parenthetical", type: "parenthetical" },
  { label: "Transition", type: "transition" },
  { label: "Shot", type: "shot" },
  { label: "General", type: "general" },
  { label: "New act", type: "new-act" },
  { label: "End of act", type: "end-of-act" },
  { label: "Lyrics", type: "lyrics" },
];

const opening = [
  { type: "scene-heading", text: "INT. ROOM" },
  { type: "action", text: "Mara walks in." },
];

const elementButton = (page: Page) => page.getByRole("button", { name: "＋ Element" });
const editors = (page: Page) => page.locator(".paragraph-editor");
const typeSelect = (page: Page, index: number) =>
  paragraphs(page).nth(index).locator("select.element-type-select");
const previewBar = (page: Page) => page.locator(".history-preview-bar");
/**
 * The index of the paragraph holding the caret, or -1 when the screenplay editor is not
 * focused. Focus lands on the shared contenteditable wrapper, so check where its caret is.
 */
const caretParagraph = (page: Page) =>
  page.evaluate(() => {
    const anchor = window.getSelection()?.anchorNode;
    const element = anchor instanceof Element ? anchor : anchor?.parentElement;
    const editor = element?.closest(".paragraph-editor");
    if (!editor || !document.activeElement?.contains(editor)) return -1;
    return Array.from(document.querySelectorAll(".paragraph-editor")).indexOf(editor);
  });
const lastType = async (page: Page) => (await renderedParagraphs(page)).at(-1)?.type;

/** Types the two opening paragraphs and puts the caret back in the first one. */
async function typeOpeningWithCaretInFirst(page: Page) {
  await typeParagraphs(
    page,
    opening.map(({ text }) => text),
  );
  await editors(page).first().click();
  await moveCaretInParagraph(page, "start");
}

/** Moves the caret to `offset` characters into the paragraph that holds it. */
async function moveCaretTo(page: Page, offset: number) {
  await moveCaretInParagraph(page, "start");
  for (let index = 0; index < offset; index++) await page.keyboard.press("ArrowRight");
}

const savedCard = (page: Page, version: string) =>
  page
    .locator(".provenance-feed .history-card:not(.history-card--working)")
    .filter({ has: page.locator("strong").getByText(version, { exact: true }) });

/** Saves a manual version with Ctrl/Cmd+S and waits for its History card. */
async function saveVersion(page: Page, version: string) {
  await editors(page).first().focus();
  await page.keyboard.press("ControlOrMeta+s");
  await expect(savedCard(page, version)).toBeVisible();
}

/**
 * Saves the opening as v0, extends the action line and saves v1, then previews v0 from the
 * History tab. Returns the live paragraphs.
 */
async function previewOlderVersion(page: Page) {
  await page.getByRole("tab", { name: /History/ }).click();
  await saveVersion(page, "v0");
  await editors(page).nth(1).click();
  await moveCaretInParagraph(page, "end");
  await page.keyboard.type(" She sits.");
  await saveVersion(page, "v1");
  await savedCard(page, "v0").click();
  await expect(previewBar(page)).toContainText("Viewing v0");
  return [opening[0], { type: "action", text: "Mara walks in. She sits." }];
}

test.beforeEach(async ({ page }) => {
  await openFreshDraft(page);
});

test.describe("＋ Element menu", () => {
  for (const { label, type } of elementTypes) {
    test(`${label} appends a focused ${type} paragraph at the end of the script`, async ({
      page,
    }) => {
      await typeOpeningWithCaretInFirst(page);

      await elementButton(page).click();
      await page.getByRole("menuitem", { name: label, exact: true }).click();
      await expect(page.getByRole("menu")).toBeHidden();

      await expect.poll(async () => (await renderedParagraphs(page)).length).toBe(3);
      await expect.poll(() => caretParagraph(page)).toBe(2);
      await expect(typeSelect(page, 2)).toHaveValue(type);
      await page.keyboard.type(`New ${label}`);

      await expectParagraphsSaved(page, [...opening, { type, text: `New ${label}` }]);
      await expect(typeSelect(page, 2)).toHaveValue(type);
    });
  }

  test("choosing an item with the keyboard matches the click path", async ({ page }) => {
    await typeOpeningWithCaretInFirst(page);

    await elementButton(page).focus();
    await page.keyboard.press("Enter");
    // Enter opens the menu on its first item; each ArrowDown moves to the next one.
    for (const [index, { label }] of elementTypes.slice(0, 6).entries()) {
      if (index > 0) await page.keyboard.press("ArrowDown");
      await expect(page.getByRole("menuitem", { name: label, exact: true })).toBeFocused();
    }
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menu")).toBeHidden();

    await expect.poll(() => caretParagraph(page)).toBe(2);
    await page.keyboard.type("CUT TO:");

    await expectParagraphsSaved(page, [...opening, { type: "transition", text: "CUT TO:" }]);
  });

  test("is disabled during a History preview and leaves the live script unchanged", async ({
    page,
  }) => {
    await typeParagraphs(
      page,
      opening.map(({ text }) => text),
    );
    const live = await previewOlderVersion(page);

    await expect(elementButton(page)).toBeDisabled();
    await elementButton(page).click({ force: true });
    await expect(page.getByRole("menu")).toBeHidden();

    await page.reload();
    await expect(paragraphs(page).first()).toBeVisible();
    await expect.poll(() => renderedParagraphs(page)).toEqual(live);
  });

  test("Undo removes the inserted paragraph", async ({ page }) => {
    await typeOpeningWithCaretInFirst(page);
    // Pause past the undo manager's 500 ms capture window so typing and the insert are separate steps.
    await page.waitForTimeout(600);

    await elementButton(page).click();
    await page.getByRole("menuitem", { name: "Character", exact: true }).click();
    await expect.poll(async () => (await renderedParagraphs(page)).length).toBe(3);
    await expect.poll(() => caretParagraph(page)).toBe(2);

    await page.keyboard.press("ControlOrMeta+z");

    await expectParagraphsSaved(page, opening);
  });
});

test.describe("Tab caret position", () => {
  test("Tab and Shift+Tab from the middle of a paragraph keep the caret offset", async ({
    page,
  }) => {
    await typeParagraphs(
      page,
      opening.map(({ text }) => text),
    );
    await moveCaretTo(page, 4);

    await page.keyboard.press("Tab");
    await expect.poll(() => lastType(page)).toBe("character");
    await page.keyboard.type("X");
    await page.keyboard.press("Shift+Tab");
    await expect.poll(() => lastType(page)).toBe("action");
    await page.keyboard.type("Y");

    await expectParagraphsSaved(page, [opening[0], { type: "action", text: "MaraXY walks in." }]);
  });

  test("Tab and Shift+Tab from the end of a paragraph keep the caret at the end", async ({
    page,
  }) => {
    await typeParagraphs(page, ["INT. ROOM", "Mara walks in"]);

    await page.keyboard.press("Tab");
    await expect.poll(() => lastType(page)).toBe("character");
    await page.keyboard.type(".");
    await page.keyboard.press("Shift+Tab");
    await expect.poll(() => lastType(page)).toBe("action");
    await page.keyboard.type("!");

    await expectParagraphsSaved(page, [opening[0], { type: "action", text: "Mara walks in.!" }]);
  });

  test("Tab on a multi-line paragraph keeps both lines and the new type", async ({ page }) => {
    await typeParagraphs(page, ["INT. ROOM", "Mara walks in."]);
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type("She sits.");

    await page.keyboard.press("Tab");
    await expect.poll(() => lastType(page)).toBe("character");

    await expectParagraphsSaved(page, [
      opening[0],
      { type: "character", text: "Mara walks in.\nShe sits." },
    ]);
    await expect(typeSelect(page, 1)).toHaveValue("character");
  });
});

test.describe("element type select", () => {
  test("changing the type right after typing keeps the typed text", async ({ page }) => {
    await typeParagraphs(page, ["INT. ROOM", "Mara walks in."]);

    await typeSelect(page, 1).selectOption("character");

    await expectParagraphsSaved(page, [opening[0], { type: "character", text: "Mara walks in." }]);
    await expect(typeSelect(page, 1)).toHaveValue("character");
  });

  test("is disabled in Annotate mode", async ({ page }) => {
    await typeParagraphs(
      page,
      opening.map(({ text }) => text),
    );
    await expect(typeSelect(page, 1)).toBeEnabled();

    await page
      .getByRole("tablist", { name: "Mode" })
      .getByRole("tab", { name: "Annotate" })
      .click();

    await expect(typeSelect(page, 0)).toBeDisabled();
    await expect(typeSelect(page, 1)).toBeDisabled();
  });

  test("is disabled during a History preview", async ({ page }) => {
    await typeParagraphs(
      page,
      opening.map(({ text }) => text),
    );
    await previewOlderVersion(page);

    await expect(typeSelect(page, 0)).toBeDisabled();
    await expect(typeSelect(page, 1)).toBeDisabled();
  });
});
