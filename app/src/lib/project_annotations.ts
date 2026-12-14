import type * as Y from "yjs";
import { transformAnnotations } from "./annotation_ranges";
import type { Signed } from "./identity";
import type { Annotation, TextDelta } from "./project_types";

export const canDeleteAnnotation = (annotation: Signed<Annotation>, identityId?: string) =>
  annotation.author.id === identityId;

const annotationMoved = (annotation: Annotation, next: Annotation | undefined) =>
  !next ||
  next.start !== annotation.start ||
  next.end !== annotation.end ||
  next.quote !== annotation.quote;

/** Ids of the annotations an edit moved, re-quoted or removed, so they can be re-signed. */
export const annotationsChangedByEdit = (current: Signed<Annotation>[], next: Annotation[]) =>
  new Set(
    current
      .filter((annotation) =>
        annotationMoved(
          annotation.payload,
          next.find((candidate) => candidate.id === annotation.payload.id),
        ),
      )
      .map((annotation) => annotation.payload.id),
  );

/** Deletes every annotation anchored to a paragraph from the shared annotation list. */
export const removeParagraphAnnotations = (
  store: Y.Array<Signed<Annotation>>,
  paragraphId: string,
) => {
  const annotations = store.toArray();
  for (let at = annotations.length - 1; at >= 0; at -= 1) {
    if (annotations[at].payload.paragraphId === paragraphId) store.delete(at, 1);
  }
};

/**
 * Swaps a paragraph's annotations for their re-signed versions in place, touching only the
 * entries the edit replaced. Entries of other paragraphs, and any added since the edit's
 * snapshot, stay put, so concurrent commits in different paragraphs merge without duplicates.
 */
export const replaceParagraphAnnotations = (
  store: Y.Array<Signed<Annotation>>,
  previous: Signed<Annotation>[],
  next: Signed<Annotation>[],
) => {
  const previousIds = new Set(previous.map((annotation) => annotation.payload.id));
  const nextById = new Map(next.map((annotation) => [annotation.payload.id, annotation]));
  const annotations = store.toArray();
  for (let at = annotations.length - 1; at >= 0; at -= 1) {
    const id = annotations[at].payload.id;
    if (!previousIds.has(id)) continue;
    const replacement = nextById.get(id);
    if (replacement === annotations[at]) continue;
    store.delete(at, 1);
    if (replacement) store.insert(at, [replacement]);
  }
};

/**
 * A paragraph's annotations after an edit, re-signing the ones it moved, re-quoted or removed.
 * Null when the edit changed none of them.
 */
export const annotationsAfterEdit = async (
  current: Signed<Annotation>[],
  edit: { after: string; changes: TextDelta[] },
  sign: (annotation: Annotation) => Promise<Signed<Annotation>>,
) => {
  const next = transformAnnotations(
    current.map((annotation) => annotation.payload),
    edit.changes,
    edit.after,
  );
  const changedIds = annotationsChangedByEdit(current, next);
  if (!changedIds.size) return null;
  return Promise.all(
    next.map(async (annotation) =>
      changedIds.has(annotation.id)
        ? sign(annotation)
        : current.find((entry) => entry.payload.id === annotation.id)!,
    ),
  );
};
