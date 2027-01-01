import * as Y from "yjs";
import type { TextDelta } from "./project_types";

export const paragraphText = (paragraph: Y.Map<unknown>) => {
  const value = paragraph.get("text");
  return value instanceof Y.Text ? value.toString() : typeof value === "string" ? value : "";
};

/**
 * The part of a paragraph's text an edit replaced, when the editor knows it: `start`..`end` of
 * the text before the edit. Diffing the texts alone can place a replacement elsewhere when the new
 * text repeats what surrounds it, such as pasting `window.` over `door.`, which diffs as a change
 * ending before the shared `.`; that misplaces the end of a note the replacement runs past (#418).
 */
export type ReplacedRange = { start: number; end: number };

/**
 * Changes `text` to `next` with one delta. The delta covers at least `replaced`, so it matches
 * the edit the user made rather than the shortest one; without `replaced` it is the shortest.
 */
export const updateYText = (
  text: Y.Text,
  next: string,
  replaced?: ReplacedRange,
): TextDelta | null => {
  const current = text.toString();
  if (current === next) return null;
  const prefixLimit = Math.min(current.length, replaced?.start ?? current.length);
  let start = 0;
  while (start < prefixLimit && start < next.length && current[start] === next[start]) start++;
  const suffixLimit = Math.max(start, replaced?.end ?? start);
  let currentEnd = current.length;
  let nextEnd = next.length;
  while (
    currentEnd > suffixLimit &&
    nextEnd > start &&
    current[currentEnd - 1] === next[nextEnd - 1]
  ) {
    currentEnd--;
    nextEnd--;
  }
  if (currentEnd > start) text.delete(start, currentEnd - start);
  if (nextEnd > start) text.insert(start, next.slice(start, nextEnd));
  return {
    index: start,
    deleteCount: currentEnd - start,
    insert: next.slice(start, nextEnd),
  };
};

/** Converts a paragraph stored with a plain-string `text` (older documents) to a shared Y.Text. */
export const migrateParagraphTextToYText = (paragraph: Y.Map<unknown>) => {
  const value = paragraph.get("text");
  if (value instanceof Y.Text) return;
  const text = new Y.Text();
  if (typeof value === "string" && value) text.insert(0, value);
  paragraph.set("text", text);
};

/** Gives every paragraph in the store a shared text, for documents saved before they had one. */
export const migrateAllParagraphTextToYText = (paragraphs: Iterable<Y.Map<unknown>>) => {
  for (const paragraph of paragraphs) migrateParagraphTextToYText(paragraph);
};

/** Changes a paragraph's shared text to `next`; null when it has none or nothing changed. */
export const updateParagraphText = (
  paragraph: Y.Map<unknown>,
  next: string,
  replaced?: ReplacedRange,
) => {
  const sharedText = paragraph.get("text");
  return sharedText instanceof Y.Text ? updateYText(sharedText, next, replaced) : null;
};
