import { dualDialogueLayout } from "./dual_dialogue";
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

/**
 * Groups a character with its parentheticals and dialogue, so they paginate as one block. Dual
 * dialogue is one block holding both speeches, the second starting at its character paragraph.
 */
export const unitsFor = (paragraphs: ScreenplayParagraph[]) => {
  const units: ScreenplayParagraph[][] = [];
  let speech: ScreenplayParagraph[] | null = null;
  for (const item of dualDialogueLayout(paragraphs)) {
    if (item.kind === "dual") {
      speech = null;
      units.push([...item.left, ...item.right]);
      continue;
    }
    const { paragraph } = item;
    if (speech && (paragraph.type === "parenthetical" || paragraph.type === "dialogue")) {
      speech.push(paragraph);
      continue;
    }
    speech = paragraph.type === "character" ? [paragraph] : null;
    units.push(speech ?? [paragraph]);
  }
  return units;
};

/** Where a dual-dialogue unit's second speech starts, or -1 for any other unit. */
export const dualSplitIndex = (unit: ScreenplayParagraph[]) =>
  unit.findIndex((paragraph, index) => index > 0 && paragraph.type === "character");
