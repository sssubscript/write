import { expect, type Page, test } from "@playwright/test";
import {
  expectParagraphsSaved,
  fdxDocument,
  importFdx,
  moveCaretInParagraph,
  openFreshDraft,
  paragraphs,
  renderedParagraphs,
  selectAcrossParagraphs,
} from "./helpers";

const pages = (page: Page) => page.locator("section.screenplay-page[data-page-number]");

const actions = (count: number) =>
  Array.from({ length: count }, (_, index) => ({ type: "Action", text: `Action ${index + 1}` }));

const renderedActions = (count: number) =>
  actions(count).map(({ text }) => ({ type: "action", text }));

/** Imports `content` into a fresh draft and waits for its first paragraph to render. */
async function importScript(page: Page, content: Parameters<typeof fdxDocument>[0], first: string) {
  await importFdx(page, "Pages.fdx", fdxDocument(content));
  await expect.poll(async () => (await renderedParagraphs(page))[0]?.text).toBe(first);
}

/** Imports 40 short Action paragraphs and waits until they are split across two pages. */
async function importTwoPages(page: Page) {
  await importScript(page, actions(40), "Action 1");
  await expect(pages(page)).toHaveCount(2);
}

/** Returns the paragraph texts on each page, in order. */
const pageTexts = (page: Page) =>
  pages(page).evaluateAll((sections) =>
    sections.map((section) =>
      Array.from(section.querySelectorAll(".paragraph-editor")).map(
        (editor) => editor.textContent || "",
      ),
    ),
  );

/** Returns the index among all paragraphs of the one holding the caret, or -1. */
const caretParagraphIndex = (page: Page) =>
  page.evaluate(() => {
    const anchor = window.getSelection()?.anchorNode;
    const element = anchor instanceof Element ? anchor : anchor?.parentElement;
    const paragraph = element?.closest(".paragraph[data-paragraph-id]");
    return Array.from(document.querySelectorAll(".paragraph[data-paragraph-id]")).indexOf(
      paragraph as Element,
    );
  });

/** Returns the caret's offset within its paragraph's text. */
const caretTextOffset = (page: Page) =>
  page.evaluate(() => {
    const selection = window.getSelection();
    const anchor = selection?.anchorNode;
    const element = anchor instanceof Element ? anchor : anchor?.parentElement;
    const editor = element?.closest(".paragraph-editor");
    if (!selection || !anchor || !editor) return -1;
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.setEnd(anchor, selection.anchorOffset);
    return range.toString().length;
  });

/** Lists paragraphs whose box extends past the box of the page that holds them. */
const clippedParagraphs = (page: Page) =>
  pages(page).evaluateAll((sections) =>
    sections.flatMap((section) => {
      const bounds = section.getBoundingClientRect();
      return Array.from(section.querySelectorAll<HTMLElement>(".paragraph")).flatMap((element) => {
        const box = element.getBoundingClientRect();
        const inside =
          box.top >= bounds.top - 1 &&
          box.bottom <= bounds.bottom + 1 &&
          box.left >= bounds.left - 1 &&
          box.right <= bounds.right + 1;
        return inside ? [] : [element.textContent?.slice(0, 40) || ""];
      });
    }),
  );

/** Clicks into the paragraph whose text is `text`, then moves the caret to one edge. */
async function placeCaret(page: Page, text: string, edge: "start" | "end") {
  await paragraphs(page)
    .filter({ has: page.locator(".paragraph-editor", { hasText: new RegExp(`^${text}$`) }) })
    .locator(".paragraph-editor")
    .click();
  await moveCaretInParagraph(page, edge);
}

test.beforeEach(async ({ page }) => {
  await openFreshDraft(page);
});

test.describe("page breaks", () => {
  test("split a long script across numbered pages", async ({ page }) => {
    await importTwoPages(page);

    const [first, second] = await pageTexts(page);
    expect([...first, ...second]).toEqual(actions(40).map(({ text }) => text));
    expect(first.length).toBeGreaterThan(0);
    expect(second.length).toBeGreaterThan(0);
    await expect(pages(page).nth(0)).toHaveAttribute("data-page-number", "1");
    await expect(pages(page).nth(1)).toHaveAttribute("data-page-number", "2");
    await expect(pages(page).nth(0).locator(".page-number")).toHaveText("1.");
    await expect(pages(page).nth(1).locator(".page-number")).toHaveText("2.");
  });

  test("Enter at the end of page 1 inserts paragraphs that are saved", async ({ page }) => {
    await importTwoPages(page);
    const [first] = await pageTexts(page);
    const last = first.at(-1) || "";

    await placeCaret(page, last, "end");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Inserted one");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Inserted two");

    const expected = renderedActions(40);
    expected.splice(
      first.length,
      0,
      { type: "action", text: "Inserted one" },
      { type: "action", text: "Inserted two" },
    );
    await expectParagraphsSaved(page, expected);
  });
  test("keep the same page breaks at any window width (#429)", async ({ page }) => {
    const scene = (index: number) => [
      { type: "Scene Heading", text: `INT. ROOM ${index + 1} - DAY` },
      {
        type: "Action",
        text: "Mara crosses the room and stops at the window, looking out at the rain for a long time.",
      },
      { type: "Character", text: "MARA" },
      { type: "Dialogue", text: "I told you this would happen. Nobody listens to me." },
    ];
    const script = Array.from({ length: 40 }, (_, index) => scene(index)).flat();
    /** Lays the script out from scratch in a `width`-wide window and returns its pages. */
    const layOut = async (width: number) => {
      await page.setViewportSize({ width, height: 900 });
      await openFreshDraft(page);
      await importScript(page, script, "INT. ROOM 1 - DAY");
      await expect.poll(async () => (await pageTexts(page)).flat().length).toBe(script.length);
      return pageTexts(page);
    };

    const wide = await layOut(1600);
    expect(wide.length).toBeGreaterThan(5);
    // At 1400px and below pages are drawn with CSS zoom; that must not move any page break.
    await layOut(1280);
    expect(
      await pages(page)
        .first()
        .evaluate((section) => getComputedStyle(section).zoom),
    ).not.toBe("1");
    await expect.poll(() => pageTexts(page)).toEqual(wide);
    expect(await clippedParagraphs(page)).toEqual([]);
  });
});

test.describe("no clipping", () => {
  test("a dialogue block taller than a page stays visible (#115)", async ({ page }) => {
    await importScript(
      page,
      [
        { type: "Scene Heading", text: "INT. HALL - NIGHT" },
        { type: "Character", text: "MARA" },
        ...Array.from({ length: 45 }, (_, index) => ({
          type: "Dialogue",
          text: `Line ${index + 1} of a long speech.`,
        })),
        { type: "Action", text: "After." },
      ],
      "INT. HALL - NIGHT",
    );
    await expect.poll(async () => (await renderedParagraphs(page)).length).toBe(48);

    expect(await clippedParagraphs(page)).toEqual([]);
  });

  test("a paragraph taller than a page stays visible (#115)", async ({ page }) => {
    const words = Array.from({ length: 1200 }, (_, index) => `word${index + 1}`).join(" ");
    await importScript(
      page,
      [
        { type: "Action", text: words },
        { type: "Action", text: "After." },
      ],
      words,
    );

    expect(await clippedParagraphs(page)).toEqual([]);
  });

  test("a short script fits inside its page", async ({ page }) => {
    await importTwoPages(page);

    expect(await clippedParagraphs(page)).toEqual([]);
  });
});

test.describe("caret across pages", () => {
  test("ArrowDown within a page moves one paragraph", async ({ page }) => {
    await importTwoPages(page);

    await placeCaret(page, "Action 11", "end");
    await page.keyboard.press("ArrowDown");

    expect(await caretParagraphIndex(page)).toBe(11);
  });

  test("ArrowDown from the last paragraph of page 1 enters page 2", async ({ page }) => {
    await importTwoPages(page);
    const [first, second] = await pageTexts(page);

    await placeCaret(page, first.at(-1) || "", "end");
    await page.keyboard.press("ArrowDown");

    expect(await caretParagraphIndex(page)).toBe(first.length);
    await page.keyboard.type("X");
    await expect.poll(async () => (await pageTexts(page))[1][0]).toContain("X");
    expect(second[0]).toBe(`Action ${first.length + 1}`);
  });

  test("ArrowUp from the first paragraph of page 2 enters page 1", async ({ page }) => {
    await importTwoPages(page);
    const [first, second] = await pageTexts(page);

    await placeCaret(page, second[0], "start");
    await page.keyboard.press("ArrowUp");

    expect(await caretParagraphIndex(page)).toBe(first.length - 1);
  });

  test("ArrowRight and ArrowLeft cross the page break", async ({ page }) => {
    await importTwoPages(page);
    const [first, second] = await pageTexts(page);

    await placeCaret(page, first.at(-1) || "", "end");
    await page.keyboard.press("ArrowRight");
    expect(await caretParagraphIndex(page)).toBe(first.length);
    expect(await caretTextOffset(page)).toBe(0);

    await placeCaret(page, second[0], "start");
    await page.keyboard.press("ArrowLeft");
    expect(await caretParagraphIndex(page)).toBe(first.length - 1);
    expect(await caretTextOffset(page)).toBe((first.at(-1) || "").length);
  });
});

test("Delete at the end of page 1 joins the first paragraph of page 2", async ({ page }) => {
  await importTwoPages(page);
  const [first, second] = await pageTexts(page);
  const last = first.at(-1) || "";

  await placeCaret(page, last, "end");
  await page.keyboard.press("Delete");

  await expect
    .poll(async () => (await renderedParagraphs(page))[first.length - 1]?.text)
    .toBe(`${last}${second[0]}`);
  expect(await caretTextOffset(page)).toBe(last.length);
  await page.keyboard.type("|");

  const expected = renderedActions(40);
  expected.splice(first.length - 1, 2, { type: "action", text: `${last}|${second[0]}` });
  await expectParagraphsSaved(page, expected);
});

test.describe("Select All", () => {
  const cases: {
    name: string;
    act: (page: Page) => Promise<void>;
    expected: { type: string; text: string }[];
  }[] = [
    {
      name: "typing replaces the script",
      act: (page) => page.keyboard.type("N"),
      expected: [{ type: "action", text: "N" }],
    },
    {
      name: "Backspace clears the script",
      act: (page) => page.keyboard.press("Backspace"),
      expected: [{ type: "action", text: "" }],
    },
    {
      name: "Cut clears the script",
      act: (page) => page.keyboard.press("ControlOrMeta+X"),
      expected: [{ type: "action", text: "" }],
    },
  ];

  for (const { name, act, expected } of cases) {
    test(`on one page, ${name} (#114)`, async ({ page }) => {
      await importScript(page, actions(4), "Action 1");
      await expect(pages(page)).toHaveCount(1);

      await placeCaret(page, "Action 2", "end");
      await page.keyboard.press("ControlOrMeta+A");
      await act(page);

      await expectParagraphsSaved(page, expected);
    });

    test(`on several pages, ${name} (#114)`, async ({ page }) => {
      await importTwoPages(page);

      await placeCaret(page, "Action 2", "end");
      await page.keyboard.press("ControlOrMeta+A");
      await act(page);

      await expectParagraphsSaved(page, expected);
    });
  }
});

test("typing over a selection that spans a page break is saved", async ({ page }) => {
  await importTwoPages(page);
  const [first, second] = await pageTexts(page);
  const last = first.at(-1) || "";

  await selectAcrossParagraphs(page, [first.length - 1, 3], [first.length, 3]);
  await page.keyboard.type("Z");

  const expected = renderedActions(40);
  expected.splice(first.length - 1, 2, {
    type: "action",
    text: `${last.slice(0, 3)}Z${second[0].slice(3)}`,
  });
  await expectParagraphsSaved(page, expected);
});

test.describe("typing while the paragraph moves to the next page", () => {
  const sentence =
    " She crosses the room slowly and picks up the phone and listens to the silence for a while" +
    " before she puts it down again.";

  /**
   * Types a Scene heading and one-line Actions until page 1 is full: the next Enter would start
   * page 2. Returns the texts typed, with the caret at the end of the last one on page 1.
   */
  async function fillFirstPage(page: Page) {
    const typed = ["INT. HOUSE"];
    await page.locator(".paragraph-editor").first().click();
    await page.keyboard.type(typed[0]);
    for (let index = 0; ; index++) {
      await page.keyboard.press("Enter");
      await expect.poll(async () => (await renderedParagraphs(page)).length).toBe(index + 2);
      if ((await pages(page).count()) > 1) break;
      typed.push(`a${index}`);
      await page.keyboard.type(typed.at(-1) as string);
    }
    await page.keyboard.press("Backspace");
    await expect(pages(page)).toHaveCount(1);
    await expect.poll(() => caretParagraphIndex(page)).toBe(typed.length - 1);
    return typed;
  }

  /** Types `lines` joined with Shift+Enter into the paragraph holding the caret. */
  async function typeLines(page: Page, lines: string[]) {
    for (const [index, line] of lines.entries()) {
      if (index > 0) await page.keyboard.press("Shift+Enter");
      await page.keyboard.type(line);
    }
  }

  const lines = Array.from({ length: 60 }, (_, index) => `line ${index}`);

  test("an Action that wraps onto page 2 keeps the whole sentence (#340)", async ({ page }) => {
    const typed = await fillFirstPage(page);
    await page.keyboard.type(sentence);

    await expect(pages(page)).toHaveCount(2);
    const expected = typed.map((text, index) => ({
      type: index === 0 ? "scene-heading" : "action",
      text,
    }));
    expected[expected.length - 1].text += sentence;
    await expect.poll(async () => (await pageTexts(page))[1]).toEqual([expected.at(-1)?.text]);
    await expectParagraphsSaved(page, expected);
  });

  test("an Action grown past a page with Shift+Enter keeps every line (#340)", async ({ page }) => {
    await page.locator(".paragraph-editor").first().click();
    await page.keyboard.type("INT. HOUSE");
    await page.keyboard.press("Enter");
    await typeLines(page, lines);
    await page.keyboard.press("Enter");
    await page.keyboard.type("After.");

    // The 60 lines are taller than a page, so they start page 2, which grows to fit them (#115),
    // and "After." starts page 3.
    await expect(pages(page)).toHaveCount(3);
    await expectParagraphsSaved(page, [
      { type: "scene-heading", text: "INT. HOUSE" },
      { type: "action", text: lines.join("\n") },
      { type: "action", text: "After." },
    ]);
  });

  test("a Dialogue grown past a page with Shift+Enter keeps every line (#340)", async ({
    page,
  }) => {
    await page.locator(".paragraph-editor").first().click();
    await page.keyboard.type("INT. HOUSE");
    await page.keyboard.press("Enter");
    await page.keyboard.type("MARA");
    await paragraphs(page)
      .nth(1)
      .locator("select.element-type-select")
      .selectOption("character", { force: true });
    await paragraphs(page).nth(1).locator(".paragraph-editor").click();
    await moveCaretInParagraph(page, "end");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await renderedParagraphs(page)).at(-1)?.type).toBe("dialogue");
    await typeLines(page, lines);
    await page.keyboard.press("Enter");
    await page.keyboard.type("After.");

    // The 60 lines are taller than a page, so they start page 2, which grows to fit them (#115),
    // and "After." starts page 3.
    await expect(pages(page)).toHaveCount(3);
    await expectParagraphsSaved(page, [
      { type: "scene-heading", text: "INT. HOUSE" },
      { type: "character", text: "MARA" },
      { type: "dialogue", text: lines.join("\n") },
      { type: "action", text: "After." },
    ]);
  });
});

test.describe("Single page", () => {
  test("shows the whole script on one unclipped page and toggles back", async ({ page }) => {
    await importTwoPages(page);

    await page.getByRole("button", { name: "Single page" }).click();
    await expect(pages(page)).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Paged view" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect((await pageTexts(page))[0]).toEqual(actions(40).map(({ text }) => text));
    expect(await clippedParagraphs(page)).toEqual([]);

    await page.getByRole("button", { name: "Paged view" }).click();
    await expect(pages(page)).toHaveCount(2);
    expect((await pageTexts(page)).flat()).toEqual(actions(40).map(({ text }) => text));
  });

  test("saves edits made in Single page", async ({ page }) => {
    await importTwoPages(page);
    await page.getByRole("button", { name: "Single page" }).click();
    await expect(pages(page)).toHaveCount(1);

    await placeCaret(page, "Action 30", "end");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Added in single page");

    const expected = renderedActions(40);
    expected.splice(30, 0, { type: "action", text: "Added in single page" });
    await page.getByRole("button", { name: "Paged view" }).click();
    await expect(pages(page)).toHaveCount(2);
    await expectParagraphsSaved(page, expected);
  });
});

test.describe("window width", () => {
  /** 160 paragraphs cycling through scene headings, action, and dialogue. */
  const script = Array.from({ length: 40 }, (_, index) => [
    { type: "Scene Heading", text: `INT. ROOM ${index + 1} - DAY` },
    {
      type: "Action",
      text: `Scene ${index + 1} begins with a long enough line of action to wrap.`,
    },
    { type: "Character", text: index % 2 ? "MARA" : "OSKAR" },
    { type: "Dialogue", text: `Line ${index + 1}, said plainly and at some length.` },
  ]).flat();

  /** The first paragraph of each page. */
  const pageStarts = async (page: Page) => (await pageTexts(page)).map((texts) => texts[0]);

  async function importAt(page: Page, width: number) {
    await page.setViewportSize({ width, height: 900 });
    await openFreshDraft(page);
    await importScript(page, script, script[0].text);
    await expect.poll(async () => (await renderedParagraphs(page)).length).toBe(script.length);
    return pageStarts(page);
  }

  test.fixme("page breaks are the same at 1600px and 1280px (#429)", async ({ page, browser }) => {
    const wide = await importAt(page, 1600);
    expect(wide.length).toBeGreaterThan(1);

    const context = await browser.newContext();
    const narrowPage = await context.newPage();
    const narrow = await importAt(narrowPage, 1280);
    await context.close();
    expect(narrow).toEqual(wide);

    // Resizing the window does not move any page break.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.waitForTimeout(500);
    expect(await pageStarts(page)).toEqual(wide);
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.waitForTimeout(500);
    expect(await pageStarts(page)).toEqual(wide);
  });
});
