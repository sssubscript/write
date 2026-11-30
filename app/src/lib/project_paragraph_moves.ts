import type * as Y from "yjs";

type ParagraphStore = Y.Array<Y.Map<unknown>>;

const isSceneHeading = (paragraph: Y.Map<unknown>, id?: string) =>
  paragraph.get("type") === "scene-heading" && (id === undefined || paragraph.get("id") === id);

/**
 * Moves one scene's paragraphs in place, before the scene heading `beforeSceneId` or to the end.
 *
 * Yjs arrays have no native move, so only the moving paragraphs are re-inserted (as clones that
 * keep their ids and text). Every other paragraph keeps its shared Y.Text, so a collaborator's
 * concurrent edits to it survive the move.
 */
export const moveSceneInStore = (
  store: ParagraphStore,
  sceneId: string,
  beforeSceneId: string | null,
) => {
  const paragraphs = store.toArray();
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

  const moving = paragraphs.slice(start, end).map((paragraph) => paragraph.clone());
  store.delete(start, end - start);
  store.insert(target > start ? target - moving.length : target, moving);
  return true;
};

const itemOrder = (paragraph: Y.Map<unknown>) => paragraph._item?.id ?? { client: 0, clock: 0 };

const createdEarlier = (a: Y.Map<unknown>, b: Y.Map<unknown>) => {
  const left = itemOrder(a);
  const right = itemOrder(b);
  return left.client !== right.client ? left.client < right.client : left.clock < right.clock;
};

/**
 * Deletes all but one copy of each paragraph id, as left behind when two peers move the same scene
 * concurrently. The survivor is the copy with the smallest Yjs item id, which is the same on every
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
