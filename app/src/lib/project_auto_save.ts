import type * as Y from "yjs";

/** How long a writer pauses before the script saves automatically. */
export const autoSaveDelayMs = 10_000;

/**
 * How much longer every writer but one waits in a shared draft. Writers who pause together would
 * otherwise each save the same text as their own version; the extra wait lets the first writer's
 * version reach the others, whose automatic save then finds nothing new and is skipped.
 */
export const collaboratorAutoSaveDelayMs = 3_000;

/**
 * The pause before this writer's automatic save. In a shared draft the writer with the lowest
 * client id saves first, so every writer agrees on who that is without exchanging messages.
 */
export const autoSaveDelay = (clientId: number, roomClientIds: Iterable<number>) => {
  for (const id of roomClientIds) {
    if (id < clientId) return autoSaveDelayMs + collaboratorAutoSaveDelayMs;
  }
  return autoSaveDelayMs;
};

/** Whether a collaborator's transaction changed the paragraphs or notes that versions record. */
export const changesScript = (
  transaction: Y.Transaction,
  stores: { paragraphStore: Y.AbstractType<unknown>; annotationStore: Y.AbstractType<unknown> },
) =>
  !transaction.local &&
  (transaction.changedParentTypes.has(stores.paragraphStore) ||
    transaction.changedParentTypes.has(stores.annotationStore));

/** Whether a collaborator's transaction saved or checked out a version. */
export const changesCurrentVersion = (transaction: Y.Transaction, meta: Y.Map<string>) =>
  !transaction.local && Boolean(transaction.changed.get(meta)?.has("currentVersionId"));
