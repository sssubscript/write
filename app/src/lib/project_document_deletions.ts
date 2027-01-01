import * as Y from "yjs";
import type { DeletedRun } from "./fdx";

const DELETIONS_FIELD = "deletions";

/**
 * A deleted run as stored on its paragraph map: `at` is its offset when stored, and `anchor`, once
 * the paragraph is in a document, a relative position in its shared text that follows later edits.
 */
type StoredDeletion = DeletedRun & { anchor?: Record<string, unknown> };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object";

/** Whether `value` is a well-formed stored deletion: non-empty text, a revision and an offset. */
const isStoredDeletion = (value: unknown): value is StoredDeletion => {
  if (!isRecord(value)) return false;
  const { text, revision, at } = value;
  if (typeof text !== "string" || !text) return false;
  return typeof revision === "string" && typeof at === "number";
};

const storedDeletions = (paragraph: Y.Map<unknown>): StoredDeletion[] => {
  const stored = paragraph.get(DELETIONS_FIELD);
  return Array.isArray(stored) ? stored.filter(isStoredDeletion) : [];
};

// Before the paragraph is in a document its shared text has no positions to anchor to; the stored
// offsets are used until `anchorDeletedRuns` runs.
const anchoredDeletions = (paragraph: Y.Map<unknown>, runs: StoredDeletion[]) => {
  const text = paragraph.get("text");
  if (!(text instanceof Y.Text) || !text.doc) return runs;
  return runs.map(({ at, text: deleted, revision, anchor }) => {
    if (anchor) return { at, text: deleted, revision, anchor };
    const index = Math.min(Math.max(0, at), text.length);
    const position = Y.createRelativePositionFromTypeIndex(text, index);
    return { at: index, text: deleted, revision, anchor: Y.relativePositionToJSON(position) };
  });
};

/**
 * Stores `runs` as the paragraph's deleted revision text, anchored in its shared text when the
 * paragraph is already in a document. Clears them when `runs` is empty.
 */
export const writeDeletedRuns = (paragraph: Y.Map<unknown>, runs: DeletedRun[] = []) => {
  const kept = runs
    .filter((run) => run.text)
    .map(({ at, text, revision }) => ({ at, text, revision }));
  if (!kept.length) {
    if (paragraph.has(DELETIONS_FIELD)) paragraph.delete(DELETIONS_FIELD);
    return;
  }
  paragraph.set(DELETIONS_FIELD, anchoredDeletions(paragraph, kept));
};

/** Anchors deleted runs stored before their paragraphs were added to a document. */
export const anchorDeletedRuns = (paragraphs: Iterable<Y.Map<unknown>>) => {
  for (const paragraph of paragraphs) {
    const runs = storedDeletions(paragraph);
    if (runs.some((run) => !run.anchor))
      paragraph.set(DELETIONS_FIELD, anchoredDeletions(paragraph, runs));
  }
};

/**
 * The paragraph's deleted revision text at its current offsets, in order. A run whose anchor no
 * longer resolves into the paragraph's shared text, such as after the text was replaced, is dropped.
 */
export const readDeletedRuns = (paragraph: Y.Map<unknown>): DeletedRun[] => {
  const text = paragraph.get("text");
  const length = text instanceof Y.Text ? text.length : String(text ?? "").length;
  return storedDeletions(paragraph)
    .flatMap(({ at, text: deleted, revision, anchor }) => {
      if (!anchor) return [{ at: Math.min(Math.max(0, at), length), text: deleted, revision }];
      if (!(text instanceof Y.Text) || !text.doc) return [];
      const position = Y.createAbsolutePositionFromRelativePosition(
        Y.createRelativePositionFromJSON(anchor),
        text.doc,
      );
      if (!position || position.type !== text) return [];
      return [{ at: Math.min(position.index, length), text: deleted, revision }];
    })
    .sort((a, b) => a.at - b.at);
};
