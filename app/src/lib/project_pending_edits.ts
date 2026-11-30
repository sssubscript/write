import { committableEdit } from "./project_document";
import type { TextDelta } from "./project_types";

const commitDelay = 400;

/**
 * Paragraph edits typed since each paragraph was last committed, with the timer that commits
 * them once typing pauses.
 */
export class PendingEdits {
  private before = new Map<string, string>();
  private after = new Map<string, string>();
  private changes = new Map<string, TextDelta[]>();
  private timers = new Map<string, ReturnType<typeof setTimeout>>();

  /** Remembers the paragraph's text before its first uncommitted edit. */
  noteBefore(id: string, text: string) {
    if (!this.before.has(id)) this.before.set(id, text);
  }

  /** Records an edit and restarts the paragraph's commit timer. */
  record(id: string, text: string, change: TextDelta, commit: () => void) {
    this.after.set(id, text);
    this.changes.set(id, [...(this.changes.get(id) || []), change]);
    const previousTimer = this.timers.get(id);
    if (previousTimer) clearTimeout(previousTimer);
    this.timers.set(id, setTimeout(commit, commitDelay));
  }

  /** Ids of the paragraphs whose commit timer is still running. */
  scheduledIds() {
    return [...this.timers.keys()];
  }

  /** Removes the paragraph's pending edit, returning it when there is anything to sign. */
  take(id: string) {
    const timer = this.timers.get(id);
    if (timer) clearTimeout(timer);
    const edit = committableEdit(this.before.get(id), this.after.get(id), this.changes.get(id));
    this.timers.delete(id);
    this.before.delete(id);
    this.after.delete(id);
    this.changes.delete(id);
    return edit;
  }

  clear() {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    this.before.clear();
    this.after.clear();
    this.changes.clear();
  }
}
