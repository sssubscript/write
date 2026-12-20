import type * as Y from "yjs";
import type { Signed } from "./identity";
import { currentVersionMatching, type VersionStores } from "./project_version_commits";
import type { Checkpoint } from "./project_types";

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
  stores: Pick<VersionStores, "paragraphStore" | "annotationStore">,
) =>
  !transaction.local &&
  (transaction.changedParentTypes.has(stores.paragraphStore) ||
    transaction.changedParentTypes.has(stores.annotationStore));

/** Whether a collaborator's transaction saved or checked out a version. */
export const changesCurrentVersion = (transaction: Y.Transaction, meta: unknown) =>
  !transaction.local &&
  [...transaction.changed].some(([type, keys]) => type === meta && keys.has("currentVersionId"));

type AutoSaveHost = {
  stores: VersionStores;
  clientId: () => number;
  roomClientIds: () => Iterable<number>;
  hasUnsavedChanges: () => boolean;
  /** The paragraphs and notes a version records. */
  versionState: () => Parameters<typeof currentVersionMatching>[1];
  /** Saves an automatic version. */
  save: () => void;
  /** Marks the script saved, because it matches the current version. */
  keep: (current: Signed<Checkpoint>) => void;
};

/**
 * Saves an automatic version once a writer pauses. Writers who pause together should save one
 * automatic version between them. A collaborator's edit restarts a pending automatic save, so
 * every writer's pause starts at the room's last edit, and a collaborator's version that matches
 * this writer's script leaves nothing unsaved.
 */
export class AutoSave {
  private timer: ReturnType<typeof setTimeout> | null = null;
  // Counts this writer's edits, so a check that awaits can tell whether the script changed meanwhile.
  private activityCount = 0;

  constructor(private readonly host: AutoSaveHost) {}

  /** Restarts the pause after an edit by this writer. */
  noteActivity() {
    this.activityCount++;
    this.schedule();
  }

  /** Cancels a pending automatic save. */
  cancel() {
    if (!this.timer) return;
    clearTimeout(this.timer);
    this.timer = null;
  }

  /** Listens to every transaction on the project's document. */
  follow = (transaction: Y.Transaction) => {
    if (this.timer && changesScript(transaction, this.host.stores)) this.schedule();
    if (this.host.hasUnsavedChanges() && changesCurrentVersion(transaction, this.host.stores.meta))
      void this.adoptMatchingVersion();
  };

  private schedule() {
    this.cancel();
    this.timer = setTimeout(
      () => {
        this.timer = null;
        this.host.save();
      },
      autoSaveDelay(this.host.clientId(), this.host.roomClientIds()),
    );
  }

  private async adoptMatchingVersion() {
    const activity = this.activityCount;
    const current = await currentVersionMatching(this.host.stores, this.host.versionState());
    if (!current || activity !== this.activityCount) return;
    this.cancel();
    this.host.keep(current);
  }
}
