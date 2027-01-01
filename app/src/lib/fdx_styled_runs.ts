import type { ScreenplayParagraph, StyledRun, TextStyle } from "./fdx_types";
import { directText, escapeXml } from "./fdx_xml";

/** Every inline style, in the order Final Draft writes them in a `Style` attribute. */
export const textStyles: TextStyle[] = ["bold", "italic", "underline", "strikeout", "allcaps"];

const finalDraftStyle: Record<TextStyle, string> = {
  bold: "Bold",
  italic: "Italic",
  underline: "Underline",
  strikeout: "Strikeout",
  allcaps: "AllCaps",
};

/** The known styles in a `Style` attribute such as `Bold+Underline`, in `textStyles` order. */
export const parseStyleAttribute = (value: string | null): TextStyle[] => {
  const names = new Set(
    (value || "")
      .split("+")
      .map((name) => name.trim().toLowerCase())
      .filter(Boolean),
  );
  return textStyles.filter((style) => names.has(style));
};

/** The styles' key, such as `bold+italic` in `textStyles` order, or undefined for no styles. */
const styleKey = (styles: readonly TextStyle[]) => {
  const ordered = textStyles.filter((style) => styles.includes(style));
  return ordered.length ? ordered.join("+") : undefined;
};

/** Each character's style key, with later runs replacing earlier ones where they overlap. */
function styleKeysPerCharacter(runs: readonly StyledRun[], length: number) {
  const perCharacter: (string | undefined)[] = new Array(length);
  for (const run of runs) {
    const key = styleKey(run.styles);
    for (let index = Math.max(0, run.start); index < Math.min(length, run.end); index++)
      perCharacter[index] = key;
  }
  return perCharacter;
}

/** One run for each stretch of characters with the same style key, skipping plain ones. */
function mergedRuns(perCharacter: readonly (string | undefined)[]) {
  const merged: StyledRun[] = [];
  let index = 0;
  while (index < perCharacter.length) {
    const key = perCharacter[index];
    let end = index + 1;
    while (end < perCharacter.length && perCharacter[end] === key) end++;
    if (key) merged.push({ start: index, end, styles: key.split("+") as TextStyle[] });
    index = end;
  }
  return merged;
}

/**
 * `runs` cleaned up: clipped to `length`, empty runs and runs without styles dropped, sorted, and
 * adjacent runs with the same styles merged. Overlapping runs keep the later run's styles where
 * they overlap. Returns undefined when nothing styled is left.
 */
export const normalizeStyledRuns = (
  runs: readonly StyledRun[] | undefined,
  length: number,
): StyledRun[] | undefined => {
  if (!runs?.length) return undefined;
  const merged = mergedRuns(styleKeysPerCharacter(runs, length));
  return merged.length ? merged : undefined;
};

/** The text split at every style change, each part with its styles (empty when plain). */
export const styledSegments = (text: string, runs: readonly StyledRun[] | undefined) => {
  const segments: { text: string; styles: TextStyle[] }[] = [];
  let index = 0;
  for (const run of normalizeStyledRuns(runs, text.length) ?? []) {
    if (run.start > index) segments.push({ text: text.slice(index, run.start), styles: [] });
    segments.push({ text: text.slice(run.start, run.end), styles: run.styles });
    index = run.end;
  }
  if (index < text.length || !segments.length)
    segments.push({ text: text.slice(index), styles: [] });
  return segments;
};

/** The styled ranges of `start`..`end` of a text, counted from `start`; undefined when plain. */
export const sliceStyledRuns = (
  runs: readonly StyledRun[] | undefined,
  start: number,
  end: number,
): StyledRun[] | undefined =>
  normalizeStyledRuns(
    runs?.map((run) => ({ ...run, start: run.start - start, end: run.end - start })),
    Math.max(0, end - start),
  );

// A paragraph's text joined from its <Text> runs, with the ranges whose run has a `Style`.
export function styledParagraphText(element: Element) {
  const runs = Array.from(element.children).filter(
    (child) => child.localName.toLowerCase() === "text",
  );
  let text = "";
  const styled: StyledRun[] = [];
  for (const run of runs) {
    const runText = run.textContent || "";
    const styles = parseStyleAttribute(run.getAttribute("Style"));
    if (styles.length && runText)
      styled.push({ start: text.length, end: text.length + runText.length, styles });
    text += runText;
  }
  if (!text) return { text: directText(element), styles: undefined };
  return { text, styles: normalizeStyledRuns(styled, text.length) };
}

/** A <Text> run of `text` with its `Style` and `RevisionID`, when it has them. */
export const textRun = (text: string, styles: readonly TextStyle[] = [], revision?: string) => {
  const style = styles.length
    ? ` Style="${styles.map((name) => finalDraftStyle[name]).join("+")}"`
    : "";
  const revised = revision ? ` RevisionID="${escapeXml(revision)}"` : "";
  return `<Text${style}${revised}>${escapeXml(text)}</Text>`;
};

// One <Text> run per styled range, with its `Style`; plain text between them gets plain runs.
export const textRuns = (paragraph: ScreenplayParagraph) =>
  styledSegments(paragraph.text, paragraph.styles)
    .map(({ text, styles }) => textRun(text, styles))
    .join("");
