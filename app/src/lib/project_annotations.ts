import type * as Y from "yjs";
import { transformAnnotations } from "./annotation_ranges";
import type { Signed } from "./identity";
import type { CommittedJoin } from "./project_pending_edits";
import type { Annotation, AnnotationAnchor, AnnotationEntry, TextDelta } from "./project_types";

export const canDeleteAnnotation = (annotation: Signed<Annotation>, identityId?: string) =>
  annotation.author.id === identityId;

/** The note `id` among `annotations` when `identityId` may delete it, otherwise undefined. */
export const deletableAnnotation = (
  annotations: AnnotationEntry[],
  id: string,
  identityId?: string,
) => {
  const annotation = annotations.find((candidate) => candidate.payload.id === id);
  return annotation && canDeleteAnnotation(annotation, identityId) ? annotation : undefined;
};

/** A note where it currently sits: its author's payload at the position later edits moved it to. */
export const anchoredAnnotation = (entry: AnnotationEntry): Annotation => {
  const anchor = entry.anchor?.payload;
  if (!anchor || anchor.annotationId !== entry.payload.id) return entry.payload;
  return {
    ...entry.payload,
    paragraphId: anchor.paragraphId ?? entry.payload.paragraphId,
    start: anchor.start,
    end: anchor.end,
    quote: anchor.quote,
  };
};

/** The paragraph a note currently sits in, following any join that moved it (#403). */
export const annotationParagraphId = (entry: AnnotationEntry) =>
  anchoredAnnotation(entry).paragraphId;

const annotationMoved = (annotation: Annotation, next: Annotation | undefined) =>
  !next ||
  next.paragraphId !== annotation.paragraphId ||
  next.start !== annotation.start ||
  next.end !== annotation.end ||
  next.quote !== annotation.quote;

/** Ids of the annotations an edit moved, re-quoted or removed, so they can be re-anchored. */
export const annotationsChangedByEdit = (current: AnnotationEntry[], next: Annotation[]) =>
  new Set(
    current
      .filter((entry) =>
        annotationMoved(
          anchoredAnnotation(entry),
          next.find((candidate) => candidate.id === entry.payload.id),
        ),
      )
      .map((entry) => entry.payload.id),
  );

/** Deletes every annotation sitting in a paragraph from the shared annotation list. */
export const removeParagraphAnnotations = (
  store: Y.Array<AnnotationEntry>,
  paragraphId: string,
) => {
  const annotations = store.toArray();
  for (let at = annotations.length - 1; at >= 0; at -= 1) {
    if (annotationParagraphId(annotations[at]) === paragraphId) store.delete(at, 1);
  }
};

/**
 * Where each note goes back in: its unchanged entry, or else the first of its copies, since a
 * concurrent edit in the same paragraph can leave more than one (#294).
 */
const keepIndexes = (annotations: AnnotationEntry[], nextById: Map<string, AnnotationEntry>) => {
  const keepAt = new Map<string, number>();
  annotations.forEach((annotation, at) => {
    const id = annotation.payload.id;
    if (!keepAt.has(id) || nextById.get(id) === annotation) keepAt.set(id, at);
  });
  return keepAt;
};

/**
 * What happens to the entry at `at`: it stays, or it is deleted and, when it is the note's kept
 * slot and the note survived the edit, `replacement` goes in its place.
 */
const entryUpdate = (
  entry: AnnotationEntry,
  isKept: boolean,
  replacement: AnnotationEntry | undefined,
): { keep: true } | { keep: false; insert: AnnotationEntry | undefined } => {
  if (isKept && replacement === entry) return { keep: true };
  return { keep: false, insert: isKept ? replacement : undefined };
};

/**
 * Swaps a paragraph's annotations for their re-anchored versions in place, touching only the
 * entries the edit replaced. Entries of other paragraphs, and any added since the edit's
 * snapshot, stay put, so concurrent commits in different paragraphs merge without duplicates.
 */
export const replaceParagraphAnnotations = (
  store: Y.Array<AnnotationEntry>,
  previous: AnnotationEntry[],
  next: AnnotationEntry[],
) => {
  const previousIds = new Set(previous.map((annotation) => annotation.payload.id));
  const nextById = new Map(next.map((annotation) => [annotation.payload.id, annotation]));
  const annotations = store.toArray();
  const keepAt = keepIndexes(annotations, nextById);
  for (let at = annotations.length - 1; at >= 0; at -= 1) {
    const id = annotations[at].payload.id;
    if (!previousIds.has(id)) continue;
    const update = entryUpdate(annotations[at], keepAt.get(id) === at, nextById.get(id));
    if (update.keep) continue;
    store.delete(at, 1);
    if (update.insert) store.insert(at, [update.insert]);
  }
};

type Signer = <T>(payload: T) => Promise<Signed<T>>;

/**
 * The note at its new position. The editor's own notes are signed again; anyone else's keep their
 * author's signed entry, with the new position in an anchor the editor signs (#285).
 */
export const reanchor = async (
  entry: AnnotationEntry,
  moved: Annotation,
  sign: Signer,
  identityId: string | undefined,
): Promise<AnnotationEntry> => {
  if (identityId !== undefined && entry.author.id === identityId) return sign(moved);
  const anchor = await sign<AnnotationAnchor>({
    annotationId: moved.id,
    ...(moved.paragraphId === entry.payload.paragraphId ? {} : { paragraphId: moved.paragraphId }),
    start: moved.start,
    end: moved.end,
    quote: moved.quote,
    createdAt: new Date().toISOString(),
  });
  return {
    payload: entry.payload,
    author: entry.author,
    signature: entry.signature,
    algorithm: entry.algorithm,
    anchor,
  };
};

/** The notes of a paragraph whose kept text `join` moved into the paragraph `into`. */
export type JoinedAnnotations = CommittedJoin & { into: string; entries: AnnotationEntry[] };

/**
 * The notes on the kept text of a joined paragraph, moved to where that text now starts in
 * `join.into` and through the changes made after the join. Notes on text the join removed
 * shrink or go, as they do for a delete within one paragraph.
 */
const annotationsMovedByJoin = (join: JoinedAnnotations, text: string) => {
  const keptFrom = join.keptFrom ? [{ index: 0, deleteCount: join.keptFrom, insert: "" }] : [];
  const moved = transformAnnotations(join.entries.map(anchoredAnnotation), keptFrom, "").map(
    (annotation) => ({
      ...annotation,
      paragraphId: join.into,
      start: annotation.start + join.offset,
      end: annotation.end + join.offset,
    }),
  );
  return transformAnnotations(moved, join.changes, text);
};

/**
 * A paragraph's annotations after an edit, re-anchoring the ones it moved or re-quoted and
 * dropping the ones it removed, along with those of any paragraph the edit joined into it.
 * Null when the edit changed none of them.
 */
export const annotationsAfterEdit = async (
  paragraph: AnnotationEntry[],
  edit: { after: string; changes: TextDelta[] },
  sign: Signer,
  identityId?: string,
  joins: JoinedAnnotations[] = [],
) => {
  const next = [
    ...transformAnnotations(paragraph.map(anchoredAnnotation), edit.changes, edit.after),
    ...joins.flatMap((join) => annotationsMovedByJoin(join, edit.after)),
  ];
  const current = [...paragraph, ...joins.flatMap((join) => join.entries)];
  const changedIds = annotationsChangedByEdit(current, next);
  if (!changedIds.size) return null;
  return Promise.all(
    next.map(async (annotation) => {
      const entry = current.find((candidate) => candidate.payload.id === annotation.id)!;
      return changedIds.has(annotation.id) ? reanchor(entry, annotation, sign, identityId) : entry;
    }),
  );
};
