import type * as Y from "yjs";
import type { Signed } from "./identity";
import type { Annotation } from "./project_types";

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
