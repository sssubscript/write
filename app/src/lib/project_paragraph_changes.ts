import type * as Y from "yjs";
import { digest } from "./identity";
import type { EditOperation } from "./project_types";

/**
 * The operation to log for a change to paragraph `paragraphId` from `before` to `after`, with
 * digests of both. `createdAt` is read when the change is made, not once it is digested.
 */
export const paragraphChange = async (
  kind: EditOperation["kind"],
  paragraphId: string,
  values: { before: unknown; after: unknown },
  createdAt = new Date().toISOString(),
): Promise<EditOperation> => {
  const [before, after] = await Promise.all([digest(values.before), digest(values.after)]);
  return { id: crypto.randomUUID(), kind, paragraphId, before, after, createdAt };
};

/**
 * Whether giving `paragraph` type `type` changes it. Choosing Action for an imported Final Draft
 * type Write doesn't support does, as it makes the paragraph plain Action.
 */
export const changesType = (
  paragraph: Y.Map<unknown> | undefined,
  type: unknown,
): paragraph is Y.Map<unknown> =>
  !!paragraph && (paragraph.get("type") !== type || paragraph.has("fdxType"));

/** Whether marking `paragraph` as dual dialogue, or clearing the mark, changes it. */
export const changesDual = (
  paragraph: Y.Map<unknown> | undefined,
  dual: boolean,
): paragraph is Y.Map<unknown> => !!paragraph && (paragraph.get("dual") === true) !== dual;

/** Whether `transaction` came from a collaborator and changed `type` itself. */
export const isRemoteChangeTo = (
  transaction: Y.Transaction,
  type: Parameters<Y.Transaction["changedParentTypes"]["has"]>[0],
) => !transaction.local && transaction.changedParentTypes.has(type);
