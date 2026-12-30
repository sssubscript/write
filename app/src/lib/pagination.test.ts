import { describe, expect, it } from "vitest";
import type { ScreenplayParagraph } from "./fdx";
import { dialogueContinuations, pageNumbers, paginateScreenplay } from "./pagination";

const paragraph = (id: string, type: ScreenplayParagraph["type"], text = "A short line.") => ({
  id,
  type,
  text,
});

describe("screenplay pagination", () => {
  it("starts a new page when the measured screenplay elements no longer fit", () => {
    const paragraphs = [
      paragraph("one", "action"),
      paragraph("two", "action"),
      paragraph("three", "action"),
    ];

    expect(paginateScreenplay(paragraphs, { one: 400, two: 400, three: 400 })).toEqual([
      paragraphs.slice(0, 2),
      paragraphs.slice(2),
    ]);
  });

  it("starts a forced page break on a new page even when the current page has room (#460)", () => {
    const segment = { ...paragraph("segment", "general", "Segment 2"), startsNewPage: true };
    const paragraphs = [paragraph("one", "action"), segment, paragraph("two", "action")];

    expect(paginateScreenplay(paragraphs)).toEqual([[paragraphs[0]], [segment, paragraphs[2]]]);
  });

  it("does not add a blank page for a forced break that already starts a page (#460)", () => {
    const first = { ...paragraph("first", "general", "Segment 1"), startsNewPage: true };
    const overflow = { ...paragraph("overflow", "action"), startsNewPage: true };
    const paragraphs = [first, paragraph("tall", "action"), overflow];

    expect(paginateScreenplay(paragraphs, { first: 20, tall: 830, overflow: 40 })).toEqual([
      [first, paragraphs[1]],
      [overflow],
    ]);
  });

  it("moves a whole dialogue block to a new page when its character forces a break (#460)", () => {
    const character = { ...paragraph("character", "character", "ADA"), startsNewPage: true };
    const paragraphs = [paragraph("action", "action"), character, paragraph("line", "dialogue")];

    expect(paginateScreenplay(paragraphs)).toEqual([[paragraphs[0]], [character, paragraphs[2]]]);
  });

  it("keeps a character and its dialogue together", () => {
    const paragraphs = [
      paragraph("action", "action"),
      paragraph("character", "character", "ADA"),
      paragraph("dialogue", "dialogue", "We need another page."),
    ];

    expect(paginateScreenplay(paragraphs, { action: 800, character: 40, dialogue: 80 })).toEqual([
      [paragraphs[0]],
      paragraphs.slice(1),
    ]);
  });

  it("splits a dialogue block taller than a page with (MORE) and (CONT'D)", () => {
    const lines = Array.from({ length: 45 }, (_, index) =>
      paragraph(`line-${index + 1}`, "dialogue", `Line ${index + 1} of a long speech.`),
    );
    const paragraphs = [
      paragraph("heading", "scene-heading", "INT. HALL - NIGHT"),
      paragraph("mara", "character", "MARA"),
      ...lines,
      paragraph("after", "action", "After."),
    ];

    const pages = paginateScreenplay(paragraphs);

    expect(pages.flat()).toEqual(paragraphs);
    // Estimated heights: heading 64, character 45, dialogue 36, (MORE) 20, (CONT'D) 45.
    expect(pages.map((page) => page.map(({ id }) => id))).toEqual([
      ["heading", "mara", ...lines.slice(0, 20).map(({ id }) => id)],
      lines.slice(20, 42).map(({ id }) => id),
      [...lines.slice(42).map(({ id }) => id), "after"],
    ]);
    expect(dialogueContinuations(pages)).toEqual([
      { more: true, continuedCharacter: null },
      { more: true, continuedCharacter: "MARA (CONT'D)" },
      { more: false, continuedCharacter: "MARA (CONT'D)" },
    ]);
  });

  it("reserves room for (MORE) and (CONT'D) when splitting measured dialogue", () => {
    const paragraphs = [
      paragraph("ada", "character", "ADA (CONT'D)"),
      paragraph("one", "dialogue"),
      paragraph("two", "dialogue"),
      paragraph("three", "dialogue"),
    ];

    const pages = paginateScreenplay(paragraphs, { ada: 40, one: 380, two: 380, three: 380 });

    expect(pages).toEqual([paragraphs.slice(0, 3), paragraphs.slice(3)]);
    expect(dialogueContinuations(pages)[1].continuedCharacter).toBe("ADA (CONT'D)");
  });

  it("starts a split dialogue block on the next page when its opening does not fit", () => {
    const paragraphs = [
      paragraph("action", "action"),
      paragraph("ada", "character", "ADA"),
      paragraph("one", "dialogue"),
      paragraph("two", "dialogue"),
    ];

    expect(paginateScreenplay(paragraphs, { action: 700, ada: 45, one: 500, two: 500 })).toEqual([
      [paragraphs[0]],
      paragraphs.slice(1, 3),
      paragraphs.slice(3),
    ]);
  });

  it("carries a parenthetical to the page with the dialogue it introduces", () => {
    const paragraphs = [
      paragraph("ada", "character", "ADA"),
      paragraph("one", "dialogue"),
      paragraph("aside", "parenthetical", "(quietly)"),
      paragraph("two", "dialogue"),
    ];

    expect(paginateScreenplay(paragraphs, { ada: 45, one: 700, aside: 20, two: 300 })).toEqual([
      paragraphs.slice(0, 2),
      paragraphs.slice(2),
    ]);
  });

  it("keeps dual dialogue on one page, as tall as its taller speech", () => {
    const paragraphs = [
      paragraph("action", "action"),
      paragraph("ada", "character", "ADA"),
      paragraph("ada-line", "dialogue"),
      { ...paragraph("lin", "character", "LIN"), dual: true },
      paragraph("lin-line", "dialogue"),
      paragraph("after", "action"),
    ];
    const heights = { action: 400, ada: 40, "ada-line": 300, lin: 40, "lin-line": 100 };

    // Side by side, the pair takes 340 of the page, so the next 100 still fits.
    expect(paginateScreenplay(paragraphs, { ...heights, after: 100 })).toEqual([paragraphs]);
    // Stacked, the second speech no longer fits under the first.
    expect(
      paginateScreenplay(
        paragraphs.map(({ dual: _, ...rest }) => rest),
        heights,
      ).map((page) => page.map(({ id }) => id)),
    ).toEqual([
      ["action", "ada", "ada-line"],
      ["lin", "lin-line", "after"],
    ]);
  });

  it("moves a dual dialogue pair to the next page rather than splitting it", () => {
    const paragraphs = [
      paragraph("action", "action"),
      paragraph("ada", "character", "ADA"),
      paragraph("ada-line", "dialogue"),
      paragraph("ada-more", "dialogue"),
      { ...paragraph("lin", "character", "LIN"), dual: true },
      paragraph("lin-line", "dialogue"),
    ];
    const heights = { action: 700, ada: 40, "ada-line": 100, "ada-more": 100, lin: 40 };

    expect(paginateScreenplay(paragraphs, heights)).toEqual([[paragraphs[0]], paragraphs.slice(1)]);
  });

  it("gives a single paragraph taller than a page its own page", () => {
    const paragraphs = [
      paragraph("before", "action"),
      paragraph("long", "action", "word ".repeat(1200)),
      paragraph("after", "action", "After."),
    ];

    const pages = paginateScreenplay(paragraphs);

    expect(pages).toEqual([[paragraphs[0]], [paragraphs[1]], [paragraphs[2]]]);
    expect(
      dialogueContinuations(pages).every(
        ({ more, continuedCharacter }) => !more && !continuedCharacter,
      ),
    ).toBe(true);
  });
});

describe("locked pages", () => {
  const locked = (page: string, offset = 0) => ({ lockedPage: { page, offset } });

  it("numbers pages from 1 without locked pages", () => {
    const pages = paginateScreenplay(
      [paragraph("one", "action"), paragraph("two", "action"), paragraph("three", "action")],
      { one: 800, two: 800, three: 800 },
    );
    expect(pageNumbers(pages)).toEqual(["1", "2", "3"]);
  });

  it("starts each locked page at its paragraph even when the page before has room", () => {
    const paragraphs = [
      { ...paragraph("one", "action"), ...locked("12") },
      { ...paragraph("two", "action"), ...locked("13") },
      paragraph("three", "action"),
    ];
    const pages = paginateScreenplay(paragraphs, { one: 100, two: 100, three: 100 });
    expect(pages).toEqual([[paragraphs[0]], paragraphs.slice(1)]);
    expect(pageNumbers(pages)).toEqual(["12", "13"]);
  });

  it("gives pages that overflow a locked page A-page numbers and counts on after the last", () => {
    const paragraphs = [
      { ...paragraph("one", "action"), ...locked("12") },
      paragraph("two", "action"),
      paragraph("three", "action"),
      { ...paragraph("four", "action"), ...locked("13") },
      paragraph("five", "action"),
    ];
    const pages = paginateScreenplay(paragraphs, {
      one: 800,
      two: 800,
      three: 800,
      four: 800,
      five: 800,
    });
    expect(pageNumbers(pages)).toEqual(["12", "12A", "12B", "13", "14"]);
  });

  it("breaks a dialogue block at a lock inside it, continuing with (MORE) and (CONT'D)", () => {
    const paragraphs = [
      { ...paragraph("ada", "character", "ADA"), ...locked("4") },
      paragraph("first", "dialogue", "The first half."),
      { ...paragraph("second", "dialogue", "The second half."), ...locked("5", 12) },
    ];
    const pages = paginateScreenplay(paragraphs);
    expect(pages).toEqual([paragraphs.slice(0, 2), [paragraphs[2]]]);
    expect(pageNumbers(pages)).toEqual(["4", "5"]);
    expect(dialogueContinuations(pages)).toEqual([
      { more: true, continuedCharacter: null },
      { more: false, continuedCharacter: "ADA (CONT'D)" },
    ]);
  });

  it("keeps the locked number when a locked page ends up first", () => {
    const pages = paginateScreenplay([
      { ...paragraph("one", "action"), ...locked("7A") },
      paragraph("two", "action"),
    ]);
    expect(pageNumbers(pages)).toEqual(["7A"]);
  });
});
