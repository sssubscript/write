import type * as Y from "yjs";
import type { RevisionSets } from "./fdx";
import { storedTitlePage, type TitlePageLine } from "./fdx_title_page";
import type { Signed } from "./identity";
import { writeRevisionSets } from "./project_details";
import type { AnnotationEntry, Checkpoint, EditOperation } from "./project_types";

/** The shared stores a project's script lives in. */
export type DocumentStores = {
  meta: Y.Map<string>;
  paragraphStore: Y.Array<Y.Map<unknown>>;
  annotationStore: Y.Array<AnnotationEntry>;
  operationStore: Y.Array<Signed<EditOperation>>;
  checkpointStore: Y.Array<Signed<Checkpoint>>;
};

/** What a new script starts with besides its paragraphs. */
export type NewDocument = {
  title: string;
  owner: string;
  documentId: string;
  titlePage: TitlePageLine[];
  revisions: RevisionSets | null;
};

/**
 * Empties the stores for a new script: its details, paragraphs, notes, log and versions, then
 * gives it `document`'s title, title page, owner, id and revision sets.
 */
export function resetDocument(stores: DocumentStores, document: NewDocument) {
  const { meta } = stores;
  meta.set("title", document.title);
  meta.delete("logline");
  meta.delete("genres");
  if (document.titlePage.length) meta.set("titlePage", storedTitlePage(document.titlePage));
  else meta.delete("titlePage");
  meta.set("owner", document.owner);
  meta.set("documentId", document.documentId);
  writeRevisionSets(meta, document.revisions);
  stores.paragraphStore.delete(0, stores.paragraphStore.length);
  stores.annotationStore.delete(0, stores.annotationStore.length);
  stores.operationStore.delete(0, stores.operationStore.length);
  stores.checkpointStore.delete(0, stores.checkpointStore.length);
  meta.delete("currentVersionId");
  meta.delete("headCommitId");
}

/** Adds signed notes, with the operations that record adding them, to the stores. */
export function pushSignedNotes(
  stores: DocumentStores,
  notes: { annotation: AnnotationEntry; operation: Signed<EditOperation> }[],
) {
  if (!notes.length) return;
  stores.annotationStore.push(notes.map((note) => note.annotation));
  stores.operationStore.push(notes.map((note) => note.operation));
}
