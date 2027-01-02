import { styledSegments, textStyles } from "./fdx_styled_runs";
import type { StyledRun, TextStyle } from "./fdx_types";

export type DiffSegment = { type: "same" | "removed" | "added"; text: string };

const commonPrefixLength = (left: string, right: string) => {
  let length = 0;
  while (length < left.length && length < right.length && left[length] === right[length]) length++;
  return length;
};

const commonSuffixLength = (left: string, right: string, floor: number) => {
  let length = 0;
  while (
    left.length - length > floor &&
    right.length - length > floor &&
    left[left.length - length - 1] === right[right.length - length - 1]
  )
    length++;
  return length;
};

/** The single changed span between the live text and a saved version's text. */
export const diffSegments = (live: string, historic: string): DiffSegment[] => {
  const start = commonPrefixLength(live, historic);
  const suffix = commonSuffixLength(live, historic, start);
  const liveEnd = live.length - suffix;
  const historicEnd = historic.length - suffix;
  const segments: DiffSegment[] = [
    { type: "same", text: live.slice(0, start) },
    { type: "removed", text: live.slice(start, liveEnd) },
    { type: "added", text: historic.slice(start, historicEnd) },
    { type: "same", text: live.slice(liveEnd) },
  ];
  return segments.filter((segment) => segment.text);
};

/** A paragraph's text with its styled ranges, as a version or the live script holds it. */
export type StyledText = { text: string; styles?: readonly StyledRun[] };

/**
 * A part of a saved version's diff shown with the styles it has there. `restyled` is text both
 * versions share whose styles differ; `removed` is live text, shown without styles.
 */
export type StyledDiffSegment = {
  type: DiffSegment["type"] | "restyled";
  text: string;
  styles: TextStyle[];
};

/** The sorted styles of each UTF-16 unit of `text`, the unit styled runs count in. */
const stylesPerCharacter = ({ text, styles }: StyledText) =>
  styledSegments(text, styles).flatMap((segment) => {
    const sorted = textStyles.filter((style) => segment.styles.includes(style));
    return Array.from({ length: segment.text.length }, () => sorted);
  });

const sameStyles = (left: readonly TextStyle[], right: readonly TextStyle[]) =>
  left.length === right.length && left.every((style, index) => style === right[index]);

/** Adds one character to the diff, extending the last part when its type and styles match. */
const appendCharacter = (
  segments: StyledDiffSegment[],
  type: StyledDiffSegment["type"],
  character: string,
  styles: TextStyle[],
) => {
  const last = segments.at(-1);
  if (last && last.type === type && sameStyles(last.styles, styles)) last.text += character;
  else segments.push({ type, text: character, styles });
};

/** How one character of a diff segment shows, and which versions' offsets it moves past. */
type CharacterPart = {
  type: StyledDiffSegment["type"];
  styles: TextStyle[];
  advancesLive: boolean;
  advancesHistoric: boolean;
};

const characterPart = (
  segmentType: DiffSegment["type"],
  liveStyles: TextStyle[] | undefined,
  historicStyles: TextStyle[] | undefined,
): CharacterPart => {
  if (segmentType === "removed")
    return { type: "removed", styles: [], advancesLive: true, advancesHistoric: false };
  const styles = historicStyles ?? [];
  if (segmentType === "added")
    return { type: "added", styles, advancesLive: false, advancesHistoric: true };
  const type = sameStyles(styles, liveStyles ?? []) ? "same" : "restyled";
  return { type, styles, advancesLive: true, advancesHistoric: true };
};

/**
 * The saved version's paragraph diffed against the live one, each part carrying the styles the
 * version shows it in, with shared text whose styles changed marked `restyled`.
 */
export const styledDiffSegments = (live: StyledText, historic: StyledText): StyledDiffSegment[] => {
  const liveStyles = stylesPerCharacter(live);
  const historicStyles = stylesPerCharacter(historic);
  const segments: StyledDiffSegment[] = [];
  let liveIndex = 0;
  let historicIndex = 0;
  for (const segment of diffSegments(live.text, historic.text)) {
    for (const character of segment.text) {
      const part = characterPart(
        segment.type,
        liveStyles[liveIndex],
        historicStyles[historicIndex],
      );
      appendCharacter(segments, part.type, character, part.styles);
      // `for...of` walks code points; offsets count UTF-16 units like the styled runs do.
      if (part.advancesLive) liveIndex += character.length;
      if (part.advancesHistoric) historicIndex += character.length;
    }
  }
  return segments;
};
