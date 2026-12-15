import type * as Y from "yjs";
import { applyDuplicateRepair, duplicateRepairs } from "./annotation_duplicates";
import type { Signed } from "./identity";
import { reanchor } from "./project_annotations";
import type { AnnotationEntry } from "./project_types";

type Signer = <T>(payload: T) => Promise<Signed<T>>;

const annotationRepairOrigin = Symbol("duplicate-annotation-repair");

/**
 * Leaves one entry per note id after concurrent edits in the same noted paragraph each stored
 * their own copy of a moved note (#294), and puts it on the merged paragraph text. Every peer
 * keeps the same copy, so the repairs converge. Repairs run one at a time, after every change to
 * the annotation list except the repair's own.
 */
export class AnnotationRepair {
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly doc: Y.Doc,
    private readonly store: Y.Array<AnnotationEntry>,
    private readonly paragraphText: (paragraphId: string) => string | undefined,
    private readonly sign: Signer,
    private readonly identityId: () => string | undefined,
  ) {
    store.observe(this.schedule);
  }

  private schedule = (_event: unknown, transaction: Y.Transaction) => {
    if (transaction.origin === annotationRepairOrigin) return;
    void this.run();
  };

  /** Queues a repair and resolves once it and every earlier one finished. */
  run() {
    // A failed signature leaves the duplicate for the next change to repair.
    this.queue = this.queue.then(() => this.repair()).catch(() => undefined);
    return this.queue;
  }

  private async repair() {
    for (const repair of duplicateRepairs(this.store.toArray(), this.paragraphText)) {
      const replacement = repair.moved
        ? await reanchor(repair.keep, repair.moved, this.sign, this.identityId())
        : repair.keep;
      this.doc.transact(
        () => applyDuplicateRepair(this.store, repair, replacement),
        annotationRepairOrigin,
      );
    }
  }
}
