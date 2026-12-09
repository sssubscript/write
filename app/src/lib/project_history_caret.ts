import type * as Y from "yjs";

/** A caret position in a paragraph, as an offset into its text. */
export type HistoryCaret = { paragraphId: string; offset: number };

/** How the project reads the editor's caret and puts it back after an undo or redo. */
export type HistoryCaretTracking = {
  /** Where the caret was before the change now being made. */
  current: () => HistoryCaret | null;
  /** Moves the caret, and focus, to where an undo or redo leaves it. */
  restore: (caret: HistoryCaret) => void;
};

const CARET_KEY = "caret";

const asCaret = (value: unknown): HistoryCaret | null =>
  value && typeof value === "object" && "paragraphId" in value && "offset" in value
    ? (value as HistoryCaret)
    : null;

/**
 * Remembers on each undo stack item where the caret was before its change, and puts the caret
 * back there when the item is undone or redone. Undoing an edit leaves the caret where the edit
 * began; redoing it, where the caret was when it was undone.
 */
export class HistoryCarets {
  private tracking: HistoryCaretTracking | null = null;
  // The caret just before the current undo or redo, recorded on the opposite stack's new item.
  private stepCaret: HistoryCaret | null | undefined;

  constructor(
    undoManager: Y.UndoManager,
    private readonly paragraphLength: (paragraphId: string) => number | null,
  ) {
    undoManager.on("stack-item-added", ({ stackItem }) => {
      const caret = this.stepCaret === undefined ? this.current() : this.stepCaret;
      stackItem.meta.set(CARET_KEY, caret);
    });
  }

  track(tracking: HistoryCaretTracking | null) {
    this.tracking = tracking;
  }

  /** Runs an undo or redo and restores the caret its stack item recorded. */
  step(run: () => Y.UndoManager["undoStack"][number] | null) {
    const before = this.current();
    this.stepCaret = before;
    let item: ReturnType<typeof run>;
    try {
      item = run();
    } finally {
      this.stepCaret = undefined;
    }
    // Without a recorded caret (or when its paragraph is gone), keep the caret where it was.
    const caret = this.resolve(asCaret(item?.meta.get(CARET_KEY))) ?? this.resolve(before);
    if (caret) this.tracking?.restore(caret);
  }

  private current() {
    return this.tracking?.current() ?? null;
  }

  private resolve(caret: HistoryCaret | null): HistoryCaret | null {
    if (!caret) return null;
    const length = this.paragraphLength(caret.paragraphId);
    if (length === null) return null;
    return { paragraphId: caret.paragraphId, offset: Math.min(Math.max(0, caret.offset), length) };
  }
}
