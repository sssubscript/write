import type * as Y from "yjs";

/**
 * Decides where the project's undo steps begin and end. Each paragraph insert, deletion, move or
 * type change ends the current step, except inside `group`, which makes every change it makes,
 * however long its signing takes, one step that undoes and redoes together.
 */
export class UndoSteps {
  private groups = 0;

  constructor(
    private readonly undoManager: Y.UndoManager,
    private readonly captureTimeout: number,
  ) {}

  /** Starts a new undo step with the next change, unless a group is running. */
  end() {
    if (!this.groups) this.undoManager.stopCapturing();
  }

  /** Runs `edit` as a single undo step, separate from the changes before and after it. */
  async group<T>(edit: () => Promise<T>): Promise<T> {
    if (!this.groups) {
      this.undoManager.stopCapturing();
      // Merges every change after the group's first one into its step, however far apart.
      this.undoManager.captureTimeout = Number.POSITIVE_INFINITY;
    }
    this.groups += 1;
    try {
      return await edit();
    } finally {
      this.groups -= 1;
      if (!this.groups) {
        this.undoManager.captureTimeout = this.captureTimeout;
        this.undoManager.stopCapturing();
      }
    }
  }
}
