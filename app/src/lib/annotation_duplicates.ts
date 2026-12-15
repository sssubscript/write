import type * as Y from "yjs";
import { anchoredAnnotation } from "./project_annotations";
import type { Annotation, AnnotationEntry } from "./project_types";

/*
 * Two writers who commit edits in the same noted paragraph at about the same time each delete the
 * note's entry and insert their own re-anchored copy. The deletes converge but both inserts
 * survive, so the merged list holds two entries with the same note id (#294). Every peer picks
 * the same copy to keep, and moves it onto the merged paragraph text.
 */

const copyKey = (entry: AnnotationEntry) => `${entry.signature}|${entry.anchor?.signature ?? ""}`;

/** The copy every peer keeps: the one with the greatest signature key. */
const preferredCopy = (copies: AnnotationEntry[]) =>
  copies.reduce((best, copy) => (copyKey(copy) > copyKey(best) ? copy : best));

const copiesById = (entries: AnnotationEntry[]) => {
  const byId = new Map<string, AnnotationEntry[]>();
  for (const entry of entries) {
    const copies = byId.get(entry.payload.id);
    if (copies) copies.push(entry);
    else byId.set(entry.payload.id, [entry]);
  }
  return byId;
};

/** One entry per note id, keeping the copy every peer keeps, in list order. */
export const uniqueAnnotations = (entries: AnnotationEntry[]) => {
  const byId = copiesById(entries);
  if (byId.size === entries.length) return entries;
  return entries.filter((entry) => preferredCopy(byId.get(entry.payload.id)!) === entry);
};

const occurrences = (text: string, quote: string) => {
  const found: number[] = [];
  if (!quote) return found;
  for (let at = text.indexOf(quote); at >= 0; at = text.indexOf(quote, at + 1)) found.push(at);
  return found;
};

/**
 * The note moved onto `text`: where one of the copies' quotes occurs nearest the kept copy's
 * start, or its range clamped to the text when none does. Null when it already matches.
 */
export const relocatedAnnotation = (
  note: Annotation,
  quotes: string[],
  text: string,
): Annotation | null => {
  if (note.end <= text.length && text.slice(note.start, note.end) === note.quote) return null;
  const candidates = [...new Set(quotes)].flatMap((quote) =>
    occurrences(text, quote).map((start) => ({ start, end: start + quote.length })),
  );
  const nearest = candidates.sort(
    (left, right) =>
      Math.abs(left.start - note.start) - Math.abs(right.start - note.start) ||
      left.start - right.start ||
      right.end - left.end,
  )[0];
  const start = nearest?.start ?? Math.min(note.start, text.length);
  const end = nearest?.end ?? Math.min(Math.max(note.end, start), text.length);
  const moved = { ...note, start, end, quote: text.slice(start, end) };
  return moved.start === note.start && moved.end === note.end && moved.quote === note.quote
    ? null
    : moved;
};

export type DuplicateRepair = {
  id: string;
  /** Signature keys of every copy, to check that no other change landed before the repair. */
  copyKeys: string[];
  keep: AnnotationEntry;
  /** Where the kept copy has to move to match the merged paragraph text, if it has to. */
  moved: Annotation | null;
};

/** The repairs that leave one entry per note id, placed on its paragraph's current text. */
export const duplicateRepairs = (
  entries: AnnotationEntry[],
  paragraphText: (paragraphId: string) => string | undefined,
): DuplicateRepair[] =>
  [...copiesById(entries)].flatMap(([id, copies]) => {
    if (copies.length < 2) return [];
    const keep = preferredCopy(copies);
    const note = anchoredAnnotation(keep);
    const text = paragraphText(note.paragraphId);
    const quotes = copies.map((copy) => anchoredAnnotation(copy).quote);
    return [
      {
        id,
        copyKeys: copies.map(copyKey).sort(),
        keep,
        moved: text === undefined ? null : relocatedAnnotation(note, quotes, text),
      },
    ];
  });

/** Whether `entries` still hold exactly the copies the repair was planned from. */
export const repairStillApplies = (entries: AnnotationEntry[], repair: DuplicateRepair) => {
  const keys = entries
    .filter((entry) => entry.payload.id === repair.id)
    .map(copyKey)
    .sort();
  return keys.join("\n") === repair.copyKeys.join("\n");
};

/**
 * Deletes every copy of the repaired note but the kept one, or, when the note had to move, every
 * copy and puts `replacement` where the first stood. False when the copies changed meanwhile.
 */
export const applyDuplicateRepair = (
  store: Y.Array<AnnotationEntry>,
  repair: DuplicateRepair,
  replacement: AnnotationEntry,
) => {
  const entries = store.toArray();
  if (!repairStillApplies(entries, repair)) return false;
  // Identical copies (the same writer signing the same move twice) keep the first one.
  const keepKey = copyKey(repair.keep);
  const keepAt = repair.moved ? -1 : entries.findIndex((entry) => copyKey(entry) === keepKey);
  let firstAt = -1;
  for (let at = entries.length - 1; at >= 0; at -= 1) {
    if (entries[at].payload.id !== repair.id || at === keepAt) continue;
    store.delete(at, 1);
    firstAt = at;
  }
  if (repair.moved && firstAt >= 0) store.insert(firstAt, [replacement]);
  return true;
};

/** Deletes every copy of a note, in case concurrent edits left more than one. */
export const removeAnnotationCopies = (store: Y.Array<AnnotationEntry>, id: string) => {
  const entries = store.toArray();
  for (let at = entries.length - 1; at >= 0; at -= 1) {
    if (entries[at].payload.id === id) store.delete(at, 1);
  }
};
