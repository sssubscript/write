import * as Y from "yjs";
import { normalizeStyledRuns, type StyledRun, type TextStyle, textStyles } from "./fdx";

/**
 * The styled ranges of a shared text, read from its formatting attributes (`bold: true` and so on).
 * Text typed into a styled range takes its styles, as Yjs inserts inherit the preceding formatting.
 */
export const yTextStyles = (text: Y.Text): StyledRun[] | undefined => {
  const runs: StyledRun[] = [];
  let index = 0;
  for (const op of text.toDelta() as { insert?: unknown; attributes?: Record<string, unknown> }[]) {
    const length = typeof op.insert === "string" ? op.insert.length : 0;
    const styles = textStyles.filter((style) => op.attributes?.[style] === true);
    if (styles.length && length) runs.push({ start: index, end: index + length, styles });
    index += length;
  }
  return normalizeStyledRuns(runs, index);
};

const sameRuns = (a: StyledRun[] | undefined, b: StyledRun[] | undefined) =>
  JSON.stringify(a ?? []) === JSON.stringify(b ?? []);

export const styleAttributes = (styles: TextStyle[]) =>
  Object.fromEntries(textStyles.map((style) => [style, styles.includes(style) ? true : null]));

/** Formats a shared text with `runs`, clearing styles elsewhere; no change when they match. */
export const updateYTextStyles = (text: Y.Text, runs: StyledRun[] | undefined) => {
  const wanted = normalizeStyledRuns(runs, text.length);
  if (sameRuns(yTextStyles(text), wanted)) return;
  text.format(0, text.length, styleAttributes([]));
  for (const run of wanted ?? [])
    text.format(run.start, run.end - run.start, styleAttributes(run.styles));
};

/** Whether every character of `start`..`end` of a shared text has `style`; false for an empty range. */
export const yTextRangeHasStyle = (text: Y.Text, start: number, end: number, style: TextStyle) => {
  if (end <= start) return false;
  let index = 0;
  for (const op of text.toDelta() as { insert?: unknown; attributes?: Record<string, unknown> }[]) {
    const length = typeof op.insert === "string" ? op.insert.length : 0;
    const overlaps = index < end && index + length > start;
    if (overlaps && op.attributes?.[style] !== true) return false;
    index += length;
  }
  return index >= end;
};

/** Adds `style` to, or with `on` false removes it from, `start`..`end` of a shared text. */
export const setYTextStyle = (
  text: Y.Text,
  start: number,
  end: number,
  style: TextStyle,
  on: boolean,
) => {
  const from = Math.max(0, start);
  const to = Math.min(text.length, end);
  if (to > from) text.format(from, to - from, { [style]: on ? true : null });
};

/**
 * Gives `start`..`end` of a shared text exactly the styles of `runs`, whose offsets count from
 * `start`, clearing every other style in that range, as when pasting text copied from Write.
 */
export const restyleYTextRange = (
  text: Y.Text,
  start: number,
  end: number,
  runs: readonly StyledRun[] | undefined,
) => {
  const from = Math.max(0, start);
  const to = Math.min(text.length, end);
  if (to <= from) return;
  text.format(from, to - from, styleAttributes([]));
  for (const run of normalizeStyledRuns(runs, to - from) ?? [])
    text.format(from + run.start, run.end - run.start, styleAttributes(run.styles));
};

/**
 * Gives the text a join moved into `target` at `offset`, the text of `source` from `keptFrom` on,
 * the styles it had in `source`, rather than those of the text it now follows.
 */
export const carryJoinedStyles = (
  target: Y.Map<unknown>,
  source: Y.Map<unknown>,
  join: { keptFrom: number; offset: number },
) => {
  const targetText = target.get("text");
  const sourceText = source.get("text");
  if (!(targetText instanceof Y.Text) || !(sourceText instanceof Y.Text)) return;
  const length = Math.min(targetText.length - join.offset, sourceText.length - join.keptFrom);
  if (length <= 0) return;
  targetText.format(join.offset, length, styleAttributes([]));
  for (const run of yTextStyles(sourceText) ?? []) {
    const start = Math.max(run.start, join.keptFrom);
    const end = Math.min(run.end, join.keptFrom + length);
    if (end > start)
      targetText.format(
        join.offset + start - join.keptFrom,
        end - start,
        styleAttributes(run.styles),
      );
  }
};
