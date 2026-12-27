import type * as Y from "yjs";
import { uniqueAnnotations } from "./annotation_duplicates";
import type { Signed } from "./identity";
import { annotationParagraphId, annotationsAfterEdit } from "./project_annotations";
import { paragraphText } from "./project_document";
import type { CommittedJoin } from "./project_pending_edits";
import type { AnnotationEntry, TextDelta } from "./project_types";

type Signer = <T>(payload: T) => Promise<Signed<T>>;

/** What `paragraph` holds, or undefined when there is no such paragraph. */
export const textIfParagraph = (paragraph: Y.Map<unknown> | undefined) =>
  paragraph && paragraphText(paragraph);

/** Whether `paragraph` exists and setting it to `text` changes what it holds. */
export const changesParagraphText = (
  paragraph: Y.Map<unknown> | undefined,
  text: string,
): paragraph is Y.Map<unknown> => paragraph !== undefined && paragraphText(paragraph) !== text;

/**
 * The notes a commit of paragraph `id` re-anchors: its own, and for each paragraph joined into
 * it the notes that sat there, which move onto the text it kept (#403). `entries` lists them
 * all, as they stand in the shared list.
 */
export const joinedParagraphNotes = (
  annotations: AnnotationEntry[],
  id: string,
  joins: CommittedJoin[],
) => {
  const unique = uniqueAnnotations(annotations);
  const inParagraph = (paragraphId: string) =>
    unique.filter((annotation) => annotationParagraphId(annotation) === paragraphId);
  const own = inParagraph(id);
  const joined = joins.map((join) => ({
    ...join,
    into: id,
    entries: inParagraph(join.paragraphId),
  }));
  return { own, joined, entries: [...own, ...joined.flatMap((join) => join.entries)] };
};

/**
 * Where committing paragraph `id`, now holding `commit.text`, puts the notes in it and in the
 * paragraphs joined into it: the `entries` to take out of the shared list and the `replacements`
 * to put in, or null when no note moved. With no `commit.edit`, only joins moved its text.
 */
export const notesAfterCommit = async (
  annotations: AnnotationEntry[],
  id: string,
  commit: {
    edit: { after: string; changes: TextDelta[] } | null;
    joins: CommittedJoin[];
    text: string;
  },
  signer: { sign: Signer; identityId?: string },
) => {
  const notes = joinedParagraphNotes(annotations, id, commit.joins);
  const replacements = await annotationsAfterEdit(
    notes.own,
    commit.edit ?? { after: commit.text, changes: [] },
    signer.sign,
    signer.identityId,
    notes.joined,
  );
  return replacements && { entries: notes.entries, replacements };
};
