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

/**
 * The saved version's paragraph diffed against the live one, each part carrying the styles the
 * version shows it in, with shared text whose styles changed marked `restyled`.
 */
export const styledDiffSegments = (live: StyledText, historic: StyledText): StyledDiffSegment[] => {
  const liveStyles = stylesPerCharacter(live);
  const historicStyles = stylesPerCharacter(historic);
  const segments: StyledDiffSegment[] = [];
  const push = (type: StyledDiffSegment["type"], character: string, styles: TextStyle[]) => {
    const last = segments.at(-1);
    if (last && last.type === type && sameStyles(last.styles, styles)) last.text += character;
    else segments.push({ type, text: character, styles });
  };
  let liveIndex = 0;
  let historicIndex = 0;
  for (const segment of diffSegments(live.text, historic.text)) {
    for (const character of segment.text) {
      // `for...of` walks code points; offsets count UTF-16 units like the styled runs do.
      const width = character.length;
      if (segment.type === "removed") {
        push("removed", character, []);
        liveIndex += width;
        continue;
      }
      const styles = historicStyles[historicIndex] ?? [];
      const restyled =
        segment.type === "same" && !sameStyles(styles, liveStyles[liveIndex] ?? []);
      push(restyled ? "restyled" : segment.type, character, styles);
      historicIndex += width;
      if (segment.type === "same") liveIndex += width;
    }
  }
  return segments;
};
