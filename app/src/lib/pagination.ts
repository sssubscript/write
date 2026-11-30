import type { ScreenplayParagraph } from "./fdx";

const PAGE_CONTENT_HEIGHT = 860;

const charactersPerLine: Record<ScreenplayParagraph["type"], number> = {
  "scene-heading": 60,
  action: 60,
  character: 27,
  parenthetical: 28,
  dialogue: 38,
  transition: 60,
  shot: 60,
  general: 60,
};

const verticalSpace: Record<ScreenplayParagraph["type"], number> = {
  "scene-heading": 44,
  action: 16,
  character: 25,
  parenthetical: 0,
  dialogue: 16,
  transition: 48,
  shot: 16,
  general: 16,
};

const lineCount = (text: string, width: number) =>
  Math.max(
    1,
    text
      .split("\n")
      .reduce((total, line) => total + Math.max(1, Math.ceil(line.length / width)), 0),
  );

const estimatedHeight = (paragraph: ScreenplayParagraph) =>
  lineCount(paragraph.text, charactersPerLine[paragraph.type]) * 20 + verticalSpace[paragraph.type];

const unitsFor = (paragraphs: ScreenplayParagraph[]) => {
  const units: ScreenplayParagraph[][] = [];

  for (let index = 0; index < paragraphs.length; index += 1) {
    const paragraph = paragraphs[index];
    if (paragraph.type === "character") {
      const dialogue: ScreenplayParagraph[] = [paragraph];
      while (["parenthetical", "dialogue"].includes(paragraphs[index + 1]?.type || "")) {
        dialogue.push(paragraphs[index + 1]);
        index += 1;
      }
      units.push(dialogue);
    } else {
      units.push([paragraph]);
    }
  }

  return units;
};

/** Height of the "(MORE)" line closing a page whose dialogue continues on the next page. */
const MORE_HEIGHT = 20;
/** Height of the "CHARACTER (CONT'D)" line opening a page that continues a dialogue block. */
const CONTINUED_HEIGHT = 45;

const continuesDialogue = (paragraph?: ScreenplayParagraph) =>
  paragraph?.type === "dialogue" || paragraph?.type === "parenthetical";

export const paginateScreenplay = (
  paragraphs: ScreenplayParagraph[],
  measuredHeights: Record<string, number> = {},
) => {
  const heightOf = (paragraph: ScreenplayParagraph) =>
    measuredHeights[paragraph.id] || estimatedHeight(paragraph);
  const pages: ScreenplayParagraph[][] = [[]];
  let occupied = 0;
  const currentPage = () => pages.at(-1)!;
  const startPage = (initialHeight = 0) => {
    pages.push([]);
    occupied = initialHeight;
  };
  const place = (paragraph: ScreenplayParagraph) => {
    currentPage().push(paragraph);
    occupied += heightOf(paragraph);
  };

  for (const unit of unitsFor(paragraphs)) {
    const height = unit.reduce((total, paragraph) => total + heightOf(paragraph), 0);
    const [character, ...lines] = unit;
    const splitsAcrossPages =
      character.type === "character" && lines.length > 1 && height > PAGE_CONTENT_HEIGHT;

    if (!splitsAcrossPages) {
      if (currentPage().length > 0 && occupied + height > PAGE_CONTENT_HEIGHT) startPage();
      unit.forEach(place);
      continue;
    }

    // A dialogue block taller than a page continues on the next page with (MORE) / (CONT'D).
    const opening = heightOf(character) + heightOf(lines[0]) + MORE_HEIGHT;
    if (currentPage().length > 0 && occupied + opening > PAGE_CONTENT_HEIGHT) startPage();
    place(character);
    place(lines[0]);

    for (let index = 1; index < lines.length; index += 1) {
      const line = lines[index];
      const needed = heightOf(line) + (index < lines.length - 1 ? MORE_HEIGHT : 0);
      if (occupied + needed > PAGE_CONTENT_HEIGHT) {
        const page = currentPage();
        // A parenthetical stays with the dialogue it introduces.
        const carried =
          page.at(-1)?.type === "parenthetical" && page.at(-2) !== character ? page.pop() : null;
        startPage(CONTINUED_HEIGHT);
        if (carried) place(carried);
      }
      place(line);
    }
  }

  return pages;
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
