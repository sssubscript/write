import type * as Y from "yjs";
import {
  assignMissingOrderKeys,
  ORDER_FIELD,
  orderedParagraphs,
  orderKeysBetween,
  type ParagraphStore,
} from "./project_paragraph_order";

const isSceneHeading = (paragraph: Y.Map<unknown>, id?: string) =>
  paragraph.get("type") === "scene-heading" && (id === undefined || paragraph.get("id") === id);

const keyOf = (paragraph: Y.Map<unknown> | undefined) => {
  const value = paragraph?.get(ORDER_FIELD);
  return typeof value === "string" ? value : null;
};

/**
 * Moves one scene's paragraphs, in reading order, before the scene heading `beforeSceneId` or to
 * the end.
 *
 * The move only rewrites the moving paragraphs' order keys. No paragraph is deleted or re-inserted,
 * so every paragraph keeps its shared Y.Text and a collaborator's concurrent edits to it, including
 * edits inside the scene being moved, survive the move.
 */
export const moveSceneInStore = (
  store: ParagraphStore,
  sceneId: string,
  beforeSceneId: string | null,
) => {
  const paragraphs = orderedParagraphs(store);
  const start = paragraphs.findIndex((paragraph) => isSceneHeading(paragraph, sceneId));
  if (start < 0 || sceneId === beforeSceneId) return false;
  const next = paragraphs.findIndex(
    (paragraph, index) => index > start && isSceneHeading(paragraph),
  );
  const end = next < 0 ? paragraphs.length : next;
  const target = beforeSceneId
    ? paragraphs.findIndex((paragraph) => paragraph.get("id") === beforeSceneId)
    : paragraphs.length;
  if (target < 0 || (target >= start && target <= end)) return false;

  assignMissingOrderKeys(store);
  const keys = orderKeysBetween(
    keyOf(paragraphs[target - 1]),
    keyOf(paragraphs[target]),
    end - start,
  );
  paragraphs.slice(start, end).forEach((paragraph, offset) => {
    paragraph.set(ORDER_FIELD, keys[offset]);
  });
  return true;
};

const itemOrder = (paragraph: Y.Map<unknown>) => paragraph._item?.id ?? { client: 0, clock: 0 };

const createdEarlier = (a: Y.Map<unknown>, b: Y.Map<unknown>) => {
  const left = itemOrder(a);
  const right = itemOrder(b);
  return left.client !== right.client ? left.client < right.client : left.clock < right.clock;
};

/**
 * Deletes all but one copy of each paragraph id, as left behind when two peers moved the same scene
 * concurrently before moves kept paragraphs in place (and as a peer on an older version still can). The survivor is the copy with the smallest Yjs item id, which is the same on every
 * peer regardless of the order updates arrive in, so peers repairing at once never delete it.
 */
export const removeDuplicateParagraphs = (store: ParagraphStore) => {
  const paragraphs = store.toArray();
  const keep = new Map<unknown, Y.Map<unknown>>();
  for (const paragraph of paragraphs) {
    const id = paragraph.get("id");
    const kept = keep.get(id);
    if (!kept || createdEarlier(paragraph, kept)) keep.set(id, paragraph);
  }
  if (keep.size === paragraphs.length) return 0;
  let removed = 0;
  for (let index = paragraphs.length - 1; index >= 0; index--) {
    if (keep.get(paragraphs[index].get("id")) === paragraphs[index]) continue;
    store.delete(index, 1);
    removed++;
  }
  return removed;
};
