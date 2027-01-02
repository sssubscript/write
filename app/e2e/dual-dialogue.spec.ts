import { expect, type Page, test } from "@playwright/test";
import {
  expectParagraphsSaved,
  exportFdx,
  fdxDocument,
  importFdx,
  moveCaretInParagraph,
  openFreshDraft,
  paragraphs,
  readClipboard,
  renderedParagraphs,
  selectAcrossParagraphs,
  writeClipboard,
} from "./helpers";
import {
  editFromPreview,
  historyTab,
  previewVersion,
  savedCard,
  saveWithShortcut,
} from "./history";

// Editing a dual dialogue pair in Write mode (#507). The FDX round trips and the toolstrip
// toggle itself are covered in `fdx.spec.ts`.

const dualSpeeches = `<Paragraph Type="Character"><Text>ANNA</Text></Paragraph>
        <Paragraph Type="Dialogue"><Text>Left side.</Text></Paragraph>
        <Paragraph Type="Character"><Text>BEN</Text></Paragraph>
        <Paragraph Type="Dialogue"><Text>Right side.</Text></Paragraph>`;

const before = { type: "action", text: "They speak at once." };
const after = { type: "action", text: "Silence." };
const pair = [
  { type: "character", text: "ANNA" },
  { type: "dialogue", text: "Left side." },
  { type: "character", text: "BEN" },
  { type: "dialogue", text: "Right side." },
];

const dualPairs = (page: Page) => page.locator(".dual-dialogue");
const toggle = (page: Page) => page.getByRole("button", { name: "Dual dialogue" });
const dualBlocks = (xml: string) => xml.match(/<DualDialogue>/g)?.length ?? 0;

/** The paragraph whose text is exactly `text`. */
const paragraph = (page: Page, text: string) =>
  paragraphs(page).filter({
    has: page.locator(".paragraph-editor", {
      hasText: new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`),
    }),
  });
const editor = (page: Page, text: string) => paragraph(page, text).locator(".paragraph-editor");
const typeSelect = (page: Page, text: string) =>
  paragraph(page, text).locator("select.element-type-select");

/** Imports the pair between two Actions, with `speeches` in place of the ANNA/BEN speeches. */
async function importPair(page: Page, speeches = dualSpeeches) {
  await importFdx(
    page,
    "Dual.fdx",
    fdxDocument(`<Paragraph Type="Action"><Text>They speak at once.</Text></Paragraph>
    <Paragraph><DualDialogue>${speeches}</DualDialogue></Paragraph>
    <Paragraph Type="Action"><Text>Silence.</Text></Paragraph>`),
  );
  await expect.poll(async () => (await renderedParagraphs(page))[0]?.text).toBe(before.text);
  await expect(dualPairs(page)).toHaveCount(1);
}

/** Puts the caret at the end of the paragraph whose text is `text`. */
async function caretAtEnd(page: Page, text: string) {
  await editor(page, text).click();
  await moveCaretInParagraph(page, "end");
}

/** Sets a paragraph's type from its gutter menu. */
async function setType(page: Page, text: string, type: string) {
  await typeSelect(page, text).selectOption(type, { force: true });
}

test.beforeEach(async ({ page }) => {
  await openFreshDraft(page);
});

test.describe("gutter type menu in a pair", () => {
  test.use({ viewport: { width: 1600, height: 1000 } });

  test("changes the paragraph it was shown for (#505)", async ({ page }) => {
    await importPair(
      page,
      `<Paragraph Type="Character"><Text>ANNA</Text></Paragraph>
        <Paragraph Type="Parenthetical"><Text>(quietly)</Text></Paragraph>
        <Paragraph Type="Dialogue"><Text>Left side.</Text></Paragraph>
        <Paragraph Type="Character"><Text>BEN</Text></Paragraph>
        <Paragraph Type="Dialogue"><Text>Right side.</Text></Paragraph>`,
    );

    // Hovering a right-column paragraph shows that paragraph's menu.
    const ben = await editor(page, "BEN").boundingBox();
    if (!ben) throw new Error("BEN is not visible");
    await page.mouse.move(ben.x + ben.width / 2, ben.y + ben.height / 2);
    await expect(paragraph(page, "BEN")).toHaveClass(/\bis-hovered\b/);
    await expect(paragraph(page, "ANNA")).not.toHaveClass(/\bis-hovered\b/);

    // Clicking the menu shown for (quietly) focuses (quietly)'s menu.
    const quietly = await editor(page, "(quietly)").boundingBox();
    if (!quietly) throw new Error("(quietly) is not visible");
    await page.mouse.move(quietly.x + quietly.width / 2, quietly.y + quietly.height / 2);
    await expect(paragraph(page, "(quietly)")).toHaveClass(/\bis-hovered\b/);
    const menu = await typeSelect(page, "(quietly)").boundingBox();
    if (!menu) throw new Error("The menu for (quietly) is not visible");
    await page.mouse.move(menu.x + menu.width / 2, menu.y + menu.height / 2);
    await page.mouse.down();
    await page.mouse.up();
    await page.keyboard.press("Escape");
    expect(
      await typeSelect(page, "(quietly)").evaluate((select) => document.activeElement === select),
    ).toBe(true);

    await page.locator("select.element-type-select:focus").selectOption("action");
    await expect
      .poll(() => renderedParagraphs(page))
      .toEqual([
        before,
        { type: "character", text: "ANNA" },
        { type: "action", text: "(quietly)" },
        { type: "dialogue", text: "Left side." },
        { type: "character", text: "BEN" },
        { type: "dialogue", text: "Right side." },
        after,
      ]);
  });

  test("shows a right-column paragraph's menu in the right margin (#505)", async ({ page }) => {
    await importPair(page);
    const right = await editor(page, "Right side.").boundingBox();
    if (!right) throw new Error("Right side. is not visible");
    await page.mouse.move(right.x + right.width / 2, right.y + right.height / 2);
    await expect(paragraph(page, "Right side.")).toHaveClass(/\bis-hovered\b/);

    // The menu sits right of the right column, clear of the left column's gutter menu.
    const menu = await typeSelect(page, "Right side.").boundingBox();
    const leftMenu = await typeSelect(page, "Left side.").boundingBox();
    if (!menu || !leftMenu) throw new Error("A type menu has no box");
    expect(menu.x).toBeGreaterThan(right.x + right.width);
    expect(menu.x + menu.width).toBeLessThan(leftMenu.x + 820);
    const x = menu.x + menu.width / 2;
    const y = menu.y + menu.height / 2;
    await page.mouse.move(x, y);
    await expect(paragraph(page, "Right side.")).toHaveClass(/\bis-hovered\b/);
    await expect(typeSelect(page, "Right side.")).toHaveCSS("opacity", "1");
    expect(
      await typeSelect(page, "Right side.").evaluate(
        (select, [px, py]) => document.elementFromPoint(px, py) === select,
        [x, y],
      ),
    ).toBe(true);

    // The left column's invisible menus take no clicks over its visible one.
    const leftX = leftMenu.x + leftMenu.width / 2;
    const leftY = leftMenu.y + leftMenu.height / 2;
    await page.mouse.move(leftX, leftY);
    await expect(paragraph(page, "Left side.")).toHaveClass(/\bis-hovered\b/);
    expect(
      await typeSelect(page, "Left side.").evaluate(
        (select, [px, py]) => document.elementFromPoint(px, py) === select,
        [leftX, leftY],
      ),
    ).toBe(true);

    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.up();
    await page.keyboard.press("Escape");
    await page.locator("select.element-type-select:focus").selectOption("parenthetical");
    await expect
      .poll(() => renderedParagraphs(page))
      .toEqual([
        before,
        ...pair.slice(0, 3),
        { type: "parenthetical", text: "Right side." },
        after,
      ]);
  });
});

test("undo brings back a pair broken with the toolstrip, and redo breaks it again", async ({
  page,
}) => {
  await importPair(page);
  await editor(page, "Right side.").click();
  await toggle(page).click();
  await expect(dualPairs(page)).toHaveCount(0);

  await page.keyboard.press("ControlOrMeta+z");
  await expect(dualPairs(page)).toHaveCount(1);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(dualPairs(page)).toHaveCount(0);
  await expect.poll(() => renderedParagraphs(page)).toEqual([before, ...pair, after]);
});

test("Enter at the end of the left dialogue inserts an Action that breaks the pair", async ({
  page,
}) => {
  await importPair(page);
  await caretAtEnd(page, "Left side.");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Between.");
  const between = { type: "action", text: "Between." };
  await expect(dualPairs(page)).toHaveCount(0);
  await expectParagraphsSaved(page, [
    before,
    ...pair.slice(0, 2),
    between,
    ...pair.slice(2),
    after,
  ]);
  await expect(dualPairs(page)).toHaveCount(0);

  // As Dialogue it continues ANNA's speech, so BEN stands beside it again.
  await setType(page, "Between.", "dialogue");
  await expect(dualPairs(page)).toHaveCount(1);
  await expect(dualPairs(page).locator(".dual-dialogue__speech").first()).toContainText("Between.");
});

test("changing BEN to Action and back to Character restores the pair", async ({ page }) => {
  await importPair(page);
  await setType(page, "BEN", "action");
  await expect(dualPairs(page)).toHaveCount(0);

  await setType(page, "BEN", "character");
  await expect(dualPairs(page)).toHaveCount(1);
  await expect.poll(() => renderedParagraphs(page)).toEqual([before, ...pair, after]);
  expect(dualBlocks((await exportFdx(page)).xml)).toBe(1);
});

test("with ANNA's speech gone, BEN has no speech to pair with", async ({ page }) => {
  await importPair(page);
  await setType(page, "ANNA", "action");
  await expect(dualPairs(page)).toHaveCount(0);

  await editor(page, "Right side.").click();
  await expect(toggle(page)).toBeDisabled();
  expect(dualBlocks((await exportFdx(page)).xml)).toBe(0);
});

test("typing over a selection across both columns joins the text", async ({ page }) => {
  await importPair(page);
  // Paragraphs 2 and 4 are "Left side." and "Right side."
  await selectAcrossParagraphs(page, [2, 5], [4, 6]);
  await page.keyboard.type("X");
  await expectParagraphsSaved(page, [
    before,
    { type: "character", text: "ANNA" },
    { type: "dialogue", text: "Left Xside." },
    after,
  ]);
});

test("History previews and restores the pair", async ({ page }) => {
  await page.clock.install();
  await openFreshDraft(page);
  await importPair(page);
  await historyTab(page).click();
  await saveWithShortcut(page, "v0");
  await editor(page, "Right side.").click();
  await toggle(page).click();
  await expect(dualPairs(page)).toHaveCount(0);
  await saveWithShortcut(page, "v1");
  await expect(savedCard(page, "v1")).toContainText(/\b2 signed changes/);

  await previewVersion(page, "v0");
  await expect(dualPairs(page)).toHaveCount(1);
  await editFromPreview(page, "v0");
  await expect(dualPairs(page)).toHaveCount(1);
  await expectParagraphsSaved(page, [before, ...pair, after]);
  await expect(dualPairs(page)).toHaveCount(1);
});

test.describe("copy and paste", () => {
  test.use({ permissions: ["clipboard-read", "clipboard-write"] });

  test("pasting a copied pair adds its paragraphs unpaired", async ({ page }) => {
    await importPair(page);
    await writeClipboard(page, { "text/plain": "" });
    await selectAcrossParagraphs(page, [1, 0], [4, "Right side.".length]);
    await page.keyboard.press("ControlOrMeta+c");
    await expect.poll(async () => (await readClipboard(page)).text).toContain("Right side.");

    await caretAtEnd(page, "Silence.");
    await page.keyboard.press("Enter");
    await page.keyboard.press("ControlOrMeta+v");
    await expect.poll(() => renderedParagraphs(page)).toEqual([before, ...pair, after, ...pair]);
    await expect(dualPairs(page)).toHaveCount(1);
  });
});

test.describe("a tall pair", () => {
  // Wide enough that pages are drawn without CSS zoom.
  test.use({ viewport: { width: 1600, height: 1000 } });

  test("gets its own page, which grows to fit it unclipped", async ({ page }) => {
    const speech = Array.from(
      { length: 70 },
      (_, index) => `This is sentence ${index + 1} of the left speech.`,
    ).join(" ");
    await importPair(
      page,
      dualSpeeches.replace("<Text>Left side.</Text>", `<Text>${speech}</Text>`),
    );
    const pairPage = page
      .locator("section.screenplay-page[data-page-number]")
      .filter({ has: dualPairs(page) });
    await expect(pairPage).toHaveCount(1);
    await expect(pairPage.locator(".paragraph-editor", { hasText: before.text })).toHaveCount(0);
    await expect(pairPage.locator(".paragraph-editor", { hasText: after.text })).toHaveCount(0);
    const height = await pairPage.evaluate((section) => section.getBoundingClientRect().height);
    expect(height).toBeGreaterThan(1056);

    const clipped = await pairPage.evaluate((section) => {
      const bounds = section.getBoundingClientRect();
      return Array.from(section.querySelectorAll<HTMLElement>(".paragraph"))
        .filter((element) => {
          const box = element.getBoundingClientRect();
          return box.top < bounds.top - 1 || box.bottom > bounds.bottom + 1;
        })
        .map((element) => element.textContent?.slice(0, 40));
    });
    expect(clipped).toEqual([]);
  });
});

test.describe("on a 390px phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("shows both columns within the viewport", async ({ page }) => {
    await importPair(page);
    for (const text of ["ANNA", "Left side.", "BEN", "Right side."]) {
      await expect(editor(page, text)).toBeInViewport({ ratio: 1 });
    }
    const ben = await editor(page, "BEN").boundingBox();
    const anna = await editor(page, "ANNA").boundingBox();
    expect(ben && anna && ben.x > anna.x).toBe(true);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBe(0);
  });
});
