import { committableEdit } from "./project_document";
import type { TextDelta } from "./project_types";

/**
 * Text of another paragraph that a join moved into this one: from `keptFrom` in the absorbed
 * paragraph onwards, it now starts at `offset`. Its notes follow it when the edit commits (#403).
 */
export type ParagraphJoin = { paragraphId: string; keptFrom: number; offset: number };

/** A join with the changes made to the paragraph after it, which its moved notes still need. */
export type CommittedJoin = ParagraphJoin & { changes: TextDelta[] };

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
  private joins = new Map<string, (ParagraphJoin & { changeCount: number })[]>();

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

  /** Records that the paragraph's latest edit joined another paragraph's text into it. */
  join(id: string, join: ParagraphJoin) {
    const changeCount = this.changes.get(id)?.length ?? 0;
    this.joins.set(id, [...(this.joins.get(id) || []), { ...join, changeCount }]);
  }

  /** Ids of the paragraphs whose commit timer is still running. */
  scheduledIds() {
    return [...this.timers.keys()];
  }

  /**
   * Removes the paragraph's pending edit, returning it when there is anything to sign, and the
   * joins it made with the changes that followed each, or null when there is neither.
   */
  take(id: string) {
    const timer = this.timers.get(id);
    if (timer) clearTimeout(timer);
    const changes = this.changes.get(id) || [];
    const edit = committableEdit(this.before.get(id), this.after.get(id), changes);
    const joins: CommittedJoin[] = (this.joins.get(id) || []).map(({ changeCount, ...join }) => ({
      ...join,
      changes: changes.slice(changeCount),
    }));
    this.timers.delete(id);
    this.before.delete(id);
    this.after.delete(id);
    this.changes.delete(id);
    this.joins.delete(id);
    return edit || joins.length ? { edit, joins } : null;
  }

  clear() {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    this.before.clear();
    this.after.clear();
    this.changes.clear();
    this.joins.clear();
  }
}
