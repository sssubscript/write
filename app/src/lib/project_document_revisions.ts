import * as Y from "yjs";
import type { RevisionRun } from "./fdx";

/** The runs of `text` formatted with a Final Draft revision set, merged where they touch. */
export const readRevisionRuns = (text: Y.Text): RevisionRun[] => {
  const runs: RevisionRun[] = [];
  let offset = 0;
  for (const { insert, attributes } of text.toDelta() as {
    insert: unknown;
    attributes?: { revision?: unknown };
  }[]) {
    const start = offset;
    offset += typeof insert === "string" ? insert.length : 1;
    const revision = attributes?.revision;
    if (typeof revision !== "string" || !revision) continue;
    const last = runs.at(-1);
    if (last && last.end === start && last.revision === revision) last.end = offset;
    else runs.push({ start, end: offset, revision });
  }
  return runs;
};

/**
 * Formats `text`, `length` characters long, so exactly `runs` carry their revision set. Pass the
 * length for a `Y.Text` not yet in a document, which reads as empty until it is. Text typed inside
 * or right after a revised run takes that run's revision, as Yjs carries formatting into it.
 */
export const writeRevisionRuns = (text: Y.Text, runs: RevisionRun[] = [], length = text.length) => {
  if (text.doc && readRevisionRuns(text).length) text.format(0, length, { revision: null });
  for (const { start, end, revision } of runs) {
    const from = Math.max(0, start);
    const to = Math.min(end, length);
    if (revision && to > from) text.format(from, to - from, { revision });
  }
};

/** Gives text a paragraph join moved into `target` the revision sets it had in `source`. */
export const carryJoinedRevisions = (
  target: Y.Map<unknown>,
  source: Y.Map<unknown>,
  join: { keptFrom: number; offset: number },
) => {
  const targetText = target.get("text");
  const sourceText = source.get("text");
  if (!(targetText instanceof Y.Text) || !(sourceText instanceof Y.Text)) return;
  const length = Math.min(targetText.length - join.offset, sourceText.length - join.keptFrom);
  if (length <= 0) return;
  targetText.format(join.offset, length, { revision: null });
  for (const run of readRevisionRuns(sourceText)) {
    const start = Math.max(run.start, join.keptFrom);
    const end = Math.min(run.end, join.keptFrom + length);
    if (end > start)
      targetText.format(join.offset + start - join.keptFrom, end - start, {
        revision: run.revision,
      });
  }
};
