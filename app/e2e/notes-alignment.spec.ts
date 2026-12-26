import { expect, type Page, test } from "@playwright/test";
import {
  fdxDocument,
  importFdx,
  openFreshDraft,
  renderedParagraphs,
  selectAcrossParagraphs,
  selectAnnotatable,
} from "./helpers";

const ACCENT = "é";

/**
 * Every element type, with `ß` (which uppercases to `SS`), emoji, a combining accent, Actions and
 * Dialogue long enough to wrap, and a right-aligned Transition. `marked` lists one substring per
 * tool to put a note on.
 */
const script = [
  {
    type: "Scene Heading",
    text: "INT. STRAßE CAFÉ - NIGHT",
    marked: ["INT.", "STRAßE", "CAF", "NIGHT"],
  },
  {
    type: "Action",
    text: `Mara opens the door of the caf${ACCENT} 🌧️ and stands in the rain for a long, long moment while the wind pulls at her coat and the streetlights flicker on and off above the empty Straße.`,
    marked: ["opens", `caf${ACCENT}`, "🌧️ and", "Straße"],
  },
  { type: "Character", text: "MARA (V.O.)", marked: ["MA", "RA", "(V", ".O.)"] },
  {
    type: "Parenthetical",
    text: "(quietly, 👋 waving)",
    marked: ["(q", "uietly", "👋", "waving)"],
  },
  {
    type: "Dialogue",
    text: `We need to go before the caf${ACCENT} closes, Straße or not 🙂, and before the rain gets any worse than this.`,
    marked: ["We need", `caf${ACCENT} closes`, "Straße", "🙂, and before the rain gets any"],
  },
  { type: "Transition", text: "SMASH CUT TO:", marked: ["SMASH", "CUT", "TO", ":"] },
  { type: "Shot", text: "CLOSE ON MARA 👀", marked: ["CLOSE", "ON", "MARA", "👀"] },
  {
    type: "General",
    text: `Straße caf${ACCENT} 👋 end`,
    marked: ["Str", "aße", `caf${ACCENT}`, "👋"],
  },
];
const tools = ["Highlight", "Strike", "Replace", "Comment"] as const;
const TYPED_INTO = 4; // The Dialogue.

const titleInput = (page: Page) => page.getByLabel("Screenplay title");
const noteCards = (page: Page) => page.locator(".note-card");

async function switchMode(page: Page, mode: "Write" | "Annotate") {
  await page.getByRole("tablist", { name: "Mode" }).getByRole("tab", { name: mode }).click();
}

async function addNote(
  page: Page,
  tool: (typeof tools)[number],
  paragraph: number,
  start: number,
  end: number,
) {
  await page.getByRole("button", { name: tool, exact: true }).click();
  await selectAnnotatable(page, { paragraph, offset: start }, { paragraph, offset: end });
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  if (tool === "Replace") await dialog.getByPlaceholder("Replacement text").fill("Swap");
  await dialog.getByPlaceholder("Add context for collaborators…").fill(`${tool} ${paragraph}`);
  await dialog.getByRole("button", { name: "Sign and add" }).click();
  await expect(dialog).toBeHidden();
}

/**
 * Compares, grapheme by grapheme, where each paragraph's `.annotation-backdrop` draws its text with
 * where `target` (`.paragraph-editor` or `.annotation-selectable`) draws it, and returns every
 * grapheme whose boxes differ by more than 1px, plus how many graphemes were compared.
 */
const misalignments = (page: Page, target: string) =>
  page.evaluate((selector) => {
    const textNodes = (root: Element) => {
      const nodes: Text[] = [];
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node as Text);
      return nodes;
    };
    /** A range over `[start, end)` of the text inside `root`, which may span text nodes. */
    const rangeAt = (root: Element, start: number, end: number) => {
      const range = document.createRange();
      let offset = 0;
      for (const node of textNodes(root)) {
        const next = offset + node.length;
        if (start >= offset && start < next) range.setStart(node, start - offset);
        if (end > offset && end <= next) {
          range.setEnd(node, end - offset);
          break;
        }
        offset = next;
      }
      return range;
    };
    const boxes = (range: Range) =>
      Array.from(range.getClientRects())
        .filter((rect) => rect.width > 0)
        .map(({ left, top, right, bottom }) => ({ left, top, right, bottom }));
    const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
    const problems: string[] = [];
    let compared = 0;
    for (const paragraph of document.querySelectorAll(".paragraph[data-paragraph-id]")) {
      const backdrop = paragraph.querySelector(".annotation-backdrop");
      const other = paragraph.querySelector(selector);
      if (!backdrop || !other) {
        problems.push(`${paragraph.className}: missing ${backdrop ? selector : "backdrop"}`);
        continue;
      }
      const text = backdrop.textContent || "";
      if ((other.textContent || "") !== text) {
        problems.push(`${paragraph.className}: text differs`);
        continue;
      }
      for (const { segment, index } of segmenter.segment(text)) {
        const a = boxes(rangeAt(backdrop, index, index + segment.length));
        const b = boxes(rangeAt(other, index, index + segment.length));
        compared += 1;
        const same =
          a.length === b.length &&
          a.every((box, i) =>
            (["left", "top", "right", "bottom"] as const).every(
              (side) => Math.abs(box[side] - b[i][side]) <= 1,
            ),
          );
        if (!same) {
          problems.push(
            `${paragraph.className} "${segment}" at ${index}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`,
          );
        }
      }
    }
    return { problems, compared };
  }, target);

async function expectAligned(page: Page, target: string) {
  await expect
    .poll(async () => (await misalignments(page, target)).problems, { timeout: 5000 })
    .toEqual([]);
  const { compared } = await misalignments(page, target);
  // Every paragraph is compared, so at least one grapheme per character of the shortest one.
  expect(compared).toBeGreaterThan(script.length * 10);
}

test.beforeEach(async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await openFreshDraft(page);
  await importFdx(
    page,
    "Straße.fdx",
    fdxDocument(script.map(({ type, text }) => ({ type, text }))),
  );
  await expect.poll(() => renderedParagraphs(page)).toHaveLength(script.length);
  await expect(titleInput(page)).toHaveValue("Straße");
  await switchMode(page, "Annotate");
  for (const [paragraph, { text, marked }] of script.entries()) {
    for (const [index, tool] of tools.entries()) {
      const start = text.indexOf(marked[index]);
      expect(start, `${marked[index]} in ${text}`).toBeGreaterThanOrEqual(0);
      await addNote(page, tool, paragraph, start, start + marked[index].length);
    }
  }
  await expect(noteCards(page)).toHaveCount(script.length * tools.length);
});

for (const width of [1600, 390]) {
  test(`note markup lines up with the text at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });

    await expectAligned(page, ".annotation-selectable");

    await switchMode(page, "Write");
    await expectAligned(page, ".paragraph-editor");

    // Type into the Dialogue, between notes, checking after every keystroke.
    const offset = script[TYPED_INTO].text.indexOf(" before");
    await selectAcrossParagraphs(page, [TYPED_INTO, offset], [TYPED_INTO, offset]);
    for (const character of [" ", "n", "o", "w", " ", "ß", "🙂", ","]) {
      await page.keyboard.type(character);
      await expectAligned(page, ".paragraph-editor");
    }
    await expect
      .poll(async () => (await renderedParagraphs(page))[TYPED_INTO].text)
      .toContain("go now ß🙂, before");

    await switchMode(page, "Annotate");
    await expectAligned(page, ".annotation-selectable");
  });
}
