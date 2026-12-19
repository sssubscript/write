import type * as Y from "yjs";
import type { ScreenplayParagraph } from "./fdx";
import { digest } from "./identity";
import { paragraphText, reorderSceneParagraphs } from "./project_document";
import {
  ORDER_FIELD,
  orderedParagraphs,
  orderKeyBetween,
  type ParagraphStore,
  repairParagraphOrder,
} from "./project_paragraph_order";

const isSceneHeading = (paragraph: Y.Map<unknown>, id?: string) =>
  paragraph.get("type") === "scene-heading" && (id === undefined || paragraph.get("id") === id);

const keyOf = (paragraph: Y.Map<unknown> | undefined) => {
  const value = paragraph?.get(ORDER_FIELD);
  return typeof value === "string" ? value : null;
};

/**
 * Moves one scene's paragraphs, in reading order, before the scene heading `beforeSceneId` or to
 * the end. Returns false when that is not a scene heading or the scene is already there.
 *
 * The move only rewrites the scene heading's order key. The scene's other paragraphs belong to the
 * heading and keep their keys, so they move with it, including a paragraph a collaborator inserts into
 * the scene at the same moment. No paragraph is deleted or re-inserted, so every paragraph keeps its
 * shared Y.Text and a collaborator's concurrent edits to it.
 */
export const moveSceneInStore = (
  store: ParagraphStore,
  sceneId: string,
  beforeSceneId: string | null,
) => {
  if (sceneId === beforeSceneId) return false;
  repairParagraphOrder(store);
  const headings = orderedParagraphs(store).filter((paragraph) => isSceneHeading(paragraph));
  const from = headings.findIndex((paragraph) => paragraph.get("id") === sceneId);
  const to = beforeSceneId
    ? headings.findIndex((paragraph) => paragraph.get("id") === beforeSceneId)
    : headings.length;
  if (from < 0 || to < 0 || to === from + 1) return false;
  const heading = headings[from];
  heading.set(ORDER_FIELD, orderKeyBetween(keyOf(headings[to - 1]), keyOf(headings[to])));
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

const paragraphIds = (paragraphs: ScreenplayParagraph[]) => paragraphs.map(({ id }) => id);

/**
 * The digests of the paragraph order before and after moving the scene `sceneId` before the scene
 * heading `beforeSceneId` (or to the end), for logging the move. Null when the move changes nothing.
 */
export const sceneMoveDigests = async (
  paragraphs: Y.Map<unknown>[],
  sceneId: string,
  beforeSceneId: string | null,
) => {
  const current = paragraphs.map((paragraph) => ({
    id: String(paragraph.get("id")),
    type: String(paragraph.get("type")) as ScreenplayParagraph["type"],
    text: paragraphText(paragraph),
  }));
  const reordered = reorderSceneParagraphs(current, sceneId, beforeSceneId);
  if (reordered === current) return null;
  return {
    before: await digest(paragraphIds(current)),
    after: await digest(paragraphIds(reordered)),
  };
};
