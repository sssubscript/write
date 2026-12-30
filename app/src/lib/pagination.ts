import type { ScreenplayParagraph } from "./fdx";
import { dualSplitIndex, estimatedHeight, unitsFor } from "./pagination_units";

const PAGE_CONTENT_HEIGHT = 860;

/** Height of the "(MORE)" line closing a page whose dialogue continues on the next page. */
const MORE_HEIGHT = 20;
/** Height of the "CHARACTER (CONT'D)" line opening a page that continues a dialogue block. */
const CONTINUED_HEIGHT = 45;

const continuesDialogue = (paragraph?: ScreenplayParagraph) =>
  paragraph?.type === "dialogue" || paragraph?.type === "parenthetical";

type Layout = {
  pages: ScreenplayParagraph[][];
  occupied: number;
  heightOf: (paragraph: ScreenplayParagraph) => number;
};

const currentPage = (layout: Layout) => layout.pages.at(-1)!;

const startPage = (layout: Layout, initialHeight = 0) => {
  layout.pages.push([]);
  layout.occupied = initialHeight;
};

const place = (layout: Layout, paragraph: ScreenplayParagraph) => {
  currentPage(layout).push(paragraph);
  layout.occupied += layout.heightOf(paragraph);
};

const hasRoomFor = (layout: Layout, height: number) =>
  layout.occupied + height <= PAGE_CONTENT_HEIGHT;

// Starts a new page unless the current one is empty or still has room for `height`.
const makeRoomFor = (layout: Layout, height: number) => {
  if (currentPage(layout).length > 0 && !hasRoomFor(layout, height)) startPage(layout);
};

const heightOfAll = (layout: Layout, paragraphs: ScreenplayParagraph[]) =>
  paragraphs.reduce((total, paragraph) => total + layout.heightOf(paragraph), 0);

// Ends the page partway through a dialogue block, opening the next one with "CHARACTER (CONT'D)".
const continueOnNextPage = (layout: Layout, character: ScreenplayParagraph) => {
  const page = currentPage(layout);
  // A parenthetical stays with the dialogue it introduces.
  const carried =
    page.at(-1)?.type === "parenthetical" && page.at(-2) !== character ? page.pop() : null;
  startPage(layout, CONTINUED_HEIGHT);
  if (carried) place(layout, carried);
};

// A dialogue block taller than a page continues on the next page with (MORE) / (CONT'D).
const placeSplitDialogue = (layout: Layout, [character, ...lines]: ScreenplayParagraph[]) => {
  makeRoomFor(layout, heightOfAll(layout, [character, lines[0]]) + MORE_HEIGHT);
  place(layout, character);
  place(layout, lines[0]);
  for (let index = 1; index < lines.length; index += 1) {
    const needed = layout.heightOf(lines[index]) + (index < lines.length - 1 ? MORE_HEIGHT : 0);
    if (!hasRoomFor(layout, needed)) continueOnNextPage(layout, character);
    place(layout, lines[index]);
  }
};

// Dual dialogue prints its speeches side by side, so it is as tall as the taller one, and it
// stays on one page.
const unitHeight = (layout: Layout, unit: ScreenplayParagraph[]) => {
  const split = dualSplitIndex(unit);
  if (split < 0) return heightOfAll(layout, unit);
  return Math.max(
    heightOfAll(layout, unit.slice(0, split)),
    heightOfAll(layout, unit.slice(split)),
  );
};

const placeUnit = (layout: Layout, unit: ScreenplayParagraph[]) => {
  // A forced page break (Final Draft's StartsNewPage) begins a new page unless this one is empty.
  if (unit[0].startsNewPage && currentPage(layout).length > 0) startPage(layout);
  const height = unitHeight(layout, unit);
  const isDual = dualSplitIndex(unit) > 0;
  const splitsAcrossPages =
    !isDual && unit[0].type === "character" && unit.length > 2 && height > PAGE_CONTENT_HEIGHT;
  if (splitsAcrossPages) {
    placeSplitDialogue(layout, unit);
    return;
  }
  makeRoomFor(layout, height);
  for (const paragraph of unit) currentPage(layout).push(paragraph);
  layout.occupied += height;
};

export const paginateScreenplay = (
  paragraphs: ScreenplayParagraph[],
  measuredHeights: Record<string, number> = {},
) => {
  const layout: Layout = {
    pages: [[]],
    occupied: 0,
    heightOf: (paragraph) => measuredHeights[paragraph.id] || estimatedHeight(paragraph),
  };
  for (const unit of lockedUnits(unitsFor(paragraphs))) {
    // A locked page always starts with the paragraph it was locked at (#459).
    if (unit[0].lockedPage && currentPage(layout).length > 0) startPage(layout);
    placeUnit(layout, unit);
  }
  return layout.pages;
};

// Splits a dialogue block where a locked page starts partway through it, so the lock can break
// the page there; the block then continues on the locked page with (MORE) and (CONT'D).
const lockedUnits = (units: ScreenplayParagraph[][]) =>
  units.flatMap((unit) => {
    const pieces: ScreenplayParagraph[][] = [];
    for (const paragraph of unit) {
      if (pieces.length === 0 || paragraph.lockedPage) pieces.push([]);
      pieces.at(-1)!.push(paragraph);
    }
    return pieces;
  });

// "A", "B", … "Z", "AA", … for the pages that overflow a locked page.
const suffix = (index: number): string =>
  (index >= 26 ? suffix(Math.floor(index / 26) - 1) : "") + String.fromCharCode(65 + (index % 26));

const leadingNumber = (label: string) => Number.parseInt(label, 10) || 0;

/**
 * The printed page number of each page. Without locked pages they count from 1. A page that
 * starts at a locked page shows the number Final Draft locked; pages that overflow it before the
 * next locked page are A-pages (12A, 12B), and pages after the last locked page count on.
 */
export const pageNumbers = (pages: ScreenplayParagraph[][]) => {
  const lockedAt = pages.map((page) => page[0]?.lockedPage?.page);
  let lastLocked = -1;
  for (let index = lockedAt.length - 1; index >= 0 && lastLocked < 0; index -= 1)
    if (lockedAt[index]) lastLocked = index;

  const labels: string[] = [];
  let locked: string | null = null;
  let overflow = 0;
  lockedAt.forEach((page, index) => {
    if (page) {
      locked = page;
      overflow = 0;
      labels.push(page);
    } else if (locked !== null && index < lastLocked) {
      labels.push(`${locked}${suffix(overflow)}`);
      overflow += 1;
    } else {
      labels.push(String(leadingNumber(labels.at(-1) || "0") + 1));
    }
  });
  return labels;
};

export type PageContinuation = {
  /** The page ends partway through a dialogue block, so it closes with "(MORE)". */
  more: boolean;
  /** The speaker whose dialogue continues at the top of this page, labeled "(CONT'D)". */
  continuedCharacter: string | null;
};

const speakerBefore = (pages: ScreenplayParagraph[][], pageIndex: number) => {
  for (let index = pageIndex; index >= 0; index -= 1) {
    const character = [...pages[index]].reverse().find(({ type }) => type === "character");
    if (character) return character.text.replace(/\s*\(CONT'D\)\s*$/i, "");
  }
  return "";
};

/** Finds the pages where a dialogue block split by `paginateScreenplay` ends or resumes. */
export const dialogueContinuations = (pages: ScreenplayParagraph[][]): PageContinuation[] => {
  const resumes = pages.map((page, index) => {
    const previous = pages[index - 1]?.at(-1);
    return (
      index > 0 &&
      continuesDialogue(page[0]) &&
      (previous?.type === "character" || continuesDialogue(previous))
    );
  });

  return pages.map((_, index) => ({
    more: resumes[index + 1] ?? false,
    continuedCharacter: resumes[index] ? `${speakerBefore(pages, index - 1)} (CONT'D)` : null,
  }));
};
