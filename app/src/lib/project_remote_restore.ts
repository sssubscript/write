import type * as Y from "yjs";
import type { VersionStores } from "./project_version_commits";
import { checkpointVersion, findCheckpoint } from "./project_versions";

/**
 * The label of the saved version a collaborator checked out with Edit from here in `transaction`,
 * or null when it was not one. A checkout moves the current version to one already saved, where
 * saving a version adds it in the same transaction. A document's first load or sync has no
 * current version before it, so it is not one either.
 */
export const collaboratorRestoredVersion = (
  event: Y.YMapEvent<string>,
  transaction: Y.Transaction,
  stores: Pick<VersionStores, "meta" | "checkpointStore">,
) => {
  if (transaction.local || transaction.changed.has(stores.checkpointStore)) return null;
  const previous = event.changes.keys.get("currentVersionId")?.oldValue;
  const current = stores.meta.get("currentVersionId");
  if (!previous || !current || previous === current) return null;
  const checkpoints = stores.checkpointStore.toArray();
  const version = findCheckpoint(checkpoints, current);
  return version ? checkpointVersion(version, checkpoints) : null;
};
