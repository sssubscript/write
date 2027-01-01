import type { ScreenplayParagraph } from "./fdx";

export const continuesDialogue = (paragraph?: ScreenplayParagraph) =>
  paragraph?.type === "dialogue" || paragraph?.type === "parenthetical";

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
