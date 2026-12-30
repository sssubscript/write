import type { ScreenplayParagraph } from "./fdx";

/**
 * Dual dialogue is two speeches printed side by side. A speech is a character paragraph and the
 * parentheticals and dialogue after it; the second speech's character carries `dual: true`, like
 * Fountain's `^`, and stands beside the speech directly before it. A flag with no speech to stand
 * beside, or whose speech before is already the right side of a pair, is ignored.
 */
export type DialogueLayoutItem =
  | { kind: "paragraph"; paragraph: ScreenplayParagraph }
  | { kind: "dual"; left: ScreenplayParagraph[]; right: ScreenplayParagraph[] };

const continuesSpeech = (paragraph?: ScreenplayParagraph) =>
  paragraph?.type === "parenthetical" || paragraph?.type === "dialogue";

/** The index after the speech starting at the character paragraph at `start`. */
const speechEnd = (paragraphs: ScreenplayParagraph[], start: number) => {
  let end = start + 1;
  while (continuesSpeech(paragraphs[end])) end += 1;
  return end;
};

/** Groups paragraphs, pairing each speech that stands beside the one before it. */
export const dualDialogueLayout = (paragraphs: ScreenplayParagraph[]): DialogueLayoutItem[] => {
  const items: DialogueLayoutItem[] = [];
  let index = 0;
  while (index < paragraphs.length) {
    const paragraph = paragraphs[index];
    if (paragraph.type === "character") {
      const leftEnd = speechEnd(paragraphs, index);
      const second = paragraphs[leftEnd];
      if (second?.type === "character" && second.dual) {
        const rightEnd = speechEnd(paragraphs, leftEnd);
        items.push({
          kind: "dual",
          left: paragraphs.slice(index, leftEnd),
          right: paragraphs.slice(leftEnd, rightEnd),
        });
        index = rightEnd;
        continue;
      }
    }
    items.push({ kind: "paragraph", paragraph });
    index += 1;
  }
  return items;
};

/** The paragraphs of each dual-dialogue pair's right side, by id. */
export const dualRightSideIds = (paragraphs: ScreenplayParagraph[]) =>
  new Set(
    dualDialogueLayout(paragraphs).flatMap((item) =>
      item.kind === "dual" ? item.right.map(({ id }) => id) : [],
    ),
  );

const speechStart = (paragraphs: ScreenplayParagraph[], index: number) => {
  let start = index;
  while (continuesSpeech(paragraphs[start])) start -= 1;
  return paragraphs[start]?.type === "character" ? start : -1;
};

const pairWithRightSide = (paragraphs: ScreenplayParagraph[], characterId: string) =>
  dualDialogueLayout(paragraphs).find(
    (item) => item.kind === "dual" && item.right[0].id === characterId,
  );

/**
 * What making or breaking dual dialogue does with the caret in paragraph `id`: the character
 * paragraph whose flag changes and whether the pair exists now. In a pair, either side breaks it;
 * in a speech after another speech, it pairs the two. Null when the caret is in no speech, or in a
 * speech with no speech before it to pair with.
 */
export const dualDialogueToggle = (paragraphs: ScreenplayParagraph[], id: string | null) => {
  const index = id ? paragraphs.findIndex((paragraph) => paragraph.id === id) : -1;
  if (index < 0) return null;
  for (const item of dualDialogueLayout(paragraphs)) {
    if (item.kind === "dual" && [...item.left, ...item.right].some((p) => p.id === id))
      return { characterId: item.right[0].id, dual: true };
  }
  const start = speechStart(paragraphs, index);
  if (start < 0) return null;
  const character = paragraphs[start];
  const paired = paragraphs.map((paragraph, at) =>
    at === start ? { ...paragraph, dual: true } : paragraph,
  );
  return pairWithRightSide(paired, character.id)
    ? { characterId: character.id, dual: false }
    : null;
};
