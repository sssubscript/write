import type * as Y from "yjs";
import { digest, type Signed } from "./identity";
import { removeDuplicateParagraphs } from "./project_paragraph_moves";
import { replaceParagraphs } from "./project_paragraph_replace";
import type { AnnotationEntry, Checkpoint } from "./project_types";
import {
  currentVersionIdOf,
  findCheckpoint,
  newCheckpoint,
  shouldCreateVersion,
} from "./project_versions";

/** The parts of a project's document that saving and checking out versions read and write. */
export type VersionStores = {
  meta: Y.Map<string>;
  paragraphStore: Y.Array<Y.Map<unknown>>;
  annotationStore: Y.Array<AnnotationEntry>;
  checkpointStore: Y.Array<Signed<Checkpoint>>;
};

type VersionRequest = Pick<Checkpoint, "kind" | "message" | "operationCount" | "state">;

/**
 * What saving a version leads to: the unsigned new version, or, when the script matches the
 * current version and the save is automatic, just that current version.
 */
export type VersionPlan =
  | { payload: Checkpoint; current?: undefined }
  | { payload?: undefined; current: Signed<Checkpoint> | undefined };

export const planVersion = async (
  stores: VersionStores,
  request: VersionRequest,
): Promise<VersionPlan> => {
  const stateHash = await digest(request.state);
  const checkpoints = stores.checkpointStore.toArray();
  const currentVersionId = currentVersionIdOf(stores.meta);
  const current = findCheckpoint(checkpoints, currentVersionId);
  if (!shouldCreateVersion(request.kind, stateHash, current?.payload.stateHash)) return { current };
  return {
    payload: newCheckpoint(checkpoints, current, {
      ...request,
      parent: currentVersionId,
      stateHash,
    }),
  };
};

/** The current version, when the script `state` matches it. */
export const currentVersionMatching = async (
  stores: VersionStores,
  state: VersionRequest["state"],
) => {
  const current = findCheckpoint(stores.checkpointStore.toArray(), currentVersionIdOf(stores.meta));
  return current && current.payload.stateHash === (await digest(state)) ? current : undefined;
};

/** Adds a signed version and makes it the current one. Call inside a transaction. */
export const recordVersion = (stores: VersionStores, version: Signed<Checkpoint>) => {
  stores.checkpointStore.push([version]);
  stores.meta.set("currentVersionId", version.payload.id);
};

type RestorableVersion = Signed<Checkpoint & { state: NonNullable<Checkpoint["state"]> }>;

/** The saved version with this id, when it holds a script state to check out. */
export const findRestorableVersion = (stores: VersionStores, versionId: string) => {
  const version = stores.checkpointStore.toArray().find((entry) => entry.payload.id === versionId);
  return version?.payload.state ? (version as RestorableVersion) : undefined;
};

/**
 * Replaces the script with a saved version's and makes it the current one. Call inside a transaction.
 * Paragraphs change in place, so a collaborator typing during the restore keeps their typing and caret.
 */
export const restoreVersion = (stores: VersionStores, version: RestorableVersion) => {
  const { state } = version.payload;
  removeDuplicateParagraphs(stores.paragraphStore);
  replaceParagraphs(stores.paragraphStore, state.paragraphs);
  stores.annotationStore.delete(0, stores.annotationStore.length);
  stores.annotationStore.push(state.annotations);
  stores.meta.set("currentVersionId", version.payload.id);
};
