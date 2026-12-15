import { paragraphEditor, placeCaret } from "./caret";
import { editorCursor } from "./caret_geometry";

/**
 * Where `offset` into `before` lands in `after`, reading the change as one replaced span: offsets
 * before the span stay, offsets after it shift by the change in length, and offsets inside it move
 * to the end of the new text.
 */
export const offsetAfterTextChange = (before: string, after: string, offset: number) => {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let beforeEnd = before.length;
  let afterEnd = after.length;
  while (beforeEnd > start && afterEnd > start && before[beforeEnd - 1] === after[afterEnd - 1]) {
    beforeEnd--;
    afterEnd--;
  }
  if (offset <= start) return offset;
  if (offset >= beforeEnd) return offset + after.length - before.length;
  return afterEnd;
};

/** The local caret in a paragraph editor, with the text it was in. */
export type KeptCaret = { paragraphId: string; anchor: number; head: number; text: string };

/** The local caret and its paragraph's text, or null when the editor does not hold it. */
export const currentKeptCaret = (): KeptCaret | null => {
  const cursor = editorCursor();
  if (!cursor) return null;
  const text = paragraphEditor(cursor.paragraphId)?.textContent ?? "";
  return { ...cursor, text };
};

/**
 * Puts the caret back where it was after a collaborator changed the text of the paragraph it is
 * in, such as by restoring a version while this writer types. React rewrites the paragraph's text
 * node, which leaves the browser's caret at the start of the paragraph. Returns whether it moved
 * the caret.
 */
export const keepCaretAcrossTextChange = (caret: KeptCaret | null, text: string | undefined) => {
  if (!caret || text === undefined || text === caret.text) return false;
  if (editorCursor()?.paragraphId !== caret.paragraphId) return false;
  const anchor = offsetAfterTextChange(caret.text, text, caret.anchor);
  const head = offsetAfterTextChange(caret.text, text, caret.head);
  return placeCaret(caret.paragraphId, Math.min(anchor, head), Math.max(anchor, head));
};
