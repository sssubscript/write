import type { ScreenplayParagraph } from "./fdx";

/** Estimated layout of screenplay paragraphs, for pagination before they are measured. */

const charactersPerLine: Record<ScreenplayParagraph["type"], number> = {
  "scene-heading": 60,
  action: 60,
  character: 27,
  parenthetical: 28,
  dialogue: 38,
  transition: 60,
  shot: 60,
  general: 60,
  "new-act": 60,
  "end-of-act": 60,
  lyrics: 38,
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
  "new-act": 48,
  "end-of-act": 48,
  lyrics: 16,
};

const lineCount = (text: string, width: number) =>
  Math.max(
    1,
    text
      .split("\n")
      .reduce((total, line) => total + Math.max(1, Math.ceil(line.length / width)), 0),
  );

export const estimatedHeight = (paragraph: ScreenplayParagraph) =>
  lineCount(paragraph.text, charactersPerLine[paragraph.type]) * 20 + verticalSpace[paragraph.type];

/** Groups a character with its parentheticals and dialogue, so they paginate as one block. */
export const unitsFor = (paragraphs: ScreenplayParagraph[]) => {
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
