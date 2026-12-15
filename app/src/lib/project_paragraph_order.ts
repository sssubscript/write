import type * as Y from "yjs";
import type { ScreenplayParagraph } from "./fdx";
import {
  mapParagraph,
  migrateParagraphTextToYText,
  updateParagraphText,
} from "./project_document";
import { assignFreshKeys, fitOrderKeys, orderOf } from "./project_order_keys";

export { ORDER_FIELD, orderKeyBetween, orderKeysBetween } from "./project_order_keys";

/**
 * Paragraph order. Paragraphs are ordered scene by scene, so a scene moves as a whole by changing one
 * key. Each scene heading `Y.Map` carries an `order` string key, and scenes read sorted by it. Every
 * other paragraph carries a `scene` field naming its scene heading's id ("" before the first scene)
 * and an `order` key that sorts it within that scene, after the heading. Moving a scene only rewrites
 * its heading's key, so its paragraphs keep their shared `Y.Text` (and any collaborator's concurrent
 * edits to it), and a paragraph a collaborator inserts into the scene at the same moment moves with
 * it. Equal keys, which two peers inserting or moving to the same spot can produce, fall back to
 * array position, which is the same on every peer.
 *
 * A paragraph with a key but no `scene` (written before scenes, or by an older peer) reads by its key
 * among the scene headings. A paragraph without a key (written before keys), or whose scene heading
 * is gone, reads right after the paragraph before it in the array, so an unkeyed document reads in
 * array order. `repairParagraphOrder` gives such paragraphs a scene and key where they read.
 */

export type ParagraphStore = Y.Array<Y.Map<unknown>>;

export const SCENE_FIELD = "scene";

const isHeading = (paragraph: Y.Map<unknown>) => paragraph.get("type") === "scene-heading";

const sceneOf = (paragraph: Y.Map<unknown>) => {
  const value = paragraph.get(SCENE_FIELD);
  return typeof value === "string" ? value : null;
};

// Where a paragraph sorts: its scene's key and array index (which separates scenes that share a key),
// then its key inside the scene (empty for the heading, so it comes first), then its array index.
type SortKey = { scene: string; sceneIndex: number; key: string; index: number };

const compareSortKeys = (a: SortKey, b: SortKey) => {
  if (a.scene !== b.scene) return a.scene < b.scene ? -1 : 1;
  if (a.sceneIndex !== b.sceneIndex) return a.sceneIndex - b.sceneIndex;
  if (a.key !== b.key) return a.key < b.key ? -1 : 1;
  return a.index - b.index;
};

/** The paragraphs in reading order. */
export const orderedParagraphs = (store: ParagraphStore) => {
  const paragraphs = store.toArray();
  const headings = new Map<unknown, { key: string; index: number }>();
  paragraphs.forEach((paragraph, index) => {
    const key = orderOf(paragraph);
    const id = paragraph.get("id");
    if (key && isHeading(paragraph) && !headings.has(id)) headings.set(id, { key, index });
  });
  let previous: SortKey = { scene: "", sceneIndex: -1, key: "", index: -1 };
  const entries = paragraphs.map((paragraph, index) => {
    const key = orderOf(paragraph);
    const scene = sceneOf(paragraph);
    const heading = scene ? headings.get(scene) : undefined;
    let sortKey: SortKey;
    if (key && isHeading(paragraph)) sortKey = { scene: key, sceneIndex: index, key: "", index };
    else if (key && scene === "") sortKey = { scene: "", sceneIndex: -1, key, index };
    else if (key && heading)
      sortKey = { scene: heading.key, sceneIndex: heading.index, key, index };
    // A key without a scene is a whole-document key from before scenes (or from an older peer).
    else if (key && scene === null) sortKey = { scene: key, sceneIndex: index, key: "", index };
    // Unkeyed, or in a scene whose heading is gone: read right after the paragraph before it.
    else sortKey = { ...previous, index };
    previous = sortKey;
    return { paragraph, sortKey };
  });
  entries.sort((a, b) => compareSortKeys(a.sortKey, b.sortKey));
  return entries.map((entry) => entry.paragraph);
};

/**
 * Sets scenes and keys so the paragraphs read in the order given, changing as few as possible.
 * Returns how many fields changed.
 */
const applyReadingOrder = (paragraphs: Y.Map<unknown>[]) => {
  let changed = fitOrderKeys(paragraphs.filter(isHeading));
  let scene = "";
  let members: Y.Map<unknown>[] = [];
  for (const paragraph of paragraphs) {
    if (isHeading(paragraph)) {
      changed += fitOrderKeys(members);
      members = [];
      scene = String(paragraph.get("id"));
      continue;
    }
    if (sceneOf(paragraph) !== scene) {
      paragraph.set(SCENE_FIELD, scene);
      changed++;
    }
    members.push(paragraph);
  }
  return changed + fitOrderKeys(members);
};

/**
 * Gives every paragraph a scene and a key that keep it where it reads now: documents from before
 * keys or scenes, paragraphs from older peers, and paragraphs whose scene heading is gone.
 * Returns how many fields changed.
 */
export const repairParagraphOrder = (store: ParagraphStore) =>
  applyReadingOrder(orderedParagraphs(store));

/** New paragraph maps, keyed and scoped in the order given, for an empty store. */
export const withOrderKeys = (paragraphs: ScreenplayParagraph[]) => {
  const maps = paragraphs.map(mapParagraph);
  const headings: Y.Map<unknown>[] = [];
  let scene = "";
  let members: Y.Map<unknown>[] = [];
  paragraphs.forEach((paragraph, index) => {
    if (paragraph.type !== "scene-heading") {
      maps[index].set(SCENE_FIELD, scene);
      members.push(maps[index]);
      return;
    }
    assignFreshKeys(members);
    members = [];
    headings.push(maps[index]);
    scene = paragraph.id;
  });
  assignFreshKeys(members);
  assignFreshKeys(headings);
  return maps;
};

/**
 * Inserts `paragraph` so it reads at `position` in reading order (the end when out of range). It joins
 * the scene it lands in, or, as a scene heading, takes the rest of that scene. It goes into the array
 * right after its reading-order predecessor, so a paragraph read by inheritance stays next to it.
 */
export const insertParagraphAt = (
  store: ParagraphStore,
  position: number,
  paragraph: Y.Map<unknown>,
) => {
  repairParagraphOrder(store);
  const ordered = orderedParagraphs(store);
  const at = Math.max(0, Math.min(position, ordered.length));
  const previous = at > 0 ? ordered[at - 1] : null;
  const arrayIndex = previous ? store.toArray().indexOf(previous) + 1 : 0;
  store.insert(arrayIndex, [paragraph]);
  applyReadingOrder([...ordered.slice(0, at), paragraph, ...ordered.slice(at)]);
};

/** Deletes `paragraph`. A deleted scene heading's paragraphs join the scene before it. */
export const removeParagraph = (store: ParagraphStore, paragraph: Y.Map<unknown>) => {
  repairParagraphOrder(store);
  const ordered = orderedParagraphs(store);
  const arrayIndex = store.toArray().indexOf(paragraph);
  if (arrayIndex < 0) return false;
  store.delete(arrayIndex, 1);
  applyReadingOrder(ordered.filter((entry) => entry !== paragraph));
  return true;
};

/**
 * Changes a paragraph's type in place. A paragraph that becomes a scene heading takes the rest of its
 * scene; a scene heading that stops being one joins its paragraphs to the scene before it.
 */
export const setParagraphType = (
  store: ParagraphStore,
  paragraph: Y.Map<unknown>,
  type: ScreenplayParagraph["type"],
) => {
  repairParagraphOrder(store);
  const ordered = orderedParagraphs(store);
  paragraph.set("type", type);
  applyReadingOrder(ordered);
};

/**
 * Makes the store hold `paragraphs`, in that reading order, changing it in place: a paragraph whose
 * id is already in the store keeps its `Y.Map` and shared `Y.Text`, which only get the type and the
 * text differences, and only paragraphs the store lacks are inserted, or it no longer needs deleted.
 * A collaborator typing into a kept paragraph at the same moment keeps their edits (and their caret),
 * where deleting and re-pushing every paragraph would drop them into a `Y.Text` that no longer exists.
 * Call inside a transaction, after removing duplicate paragraph ids.
 */
export const replaceParagraphs = (store: ParagraphStore, paragraphs: ScreenplayParagraph[]) => {
  const existing = new Map<string, Y.Map<unknown>>();
  for (const paragraph of store.toArray()) {
    const id = String(paragraph.get("id"));
    if (!existing.has(id)) existing.set(id, paragraph);
  }
  const ordered = paragraphs.map((paragraph) => {
    const kept = existing.get(paragraph.id);
    if (!kept) return mapParagraph(paragraph);
    // A version can repeat an id; later copies become new paragraphs.
    existing.delete(paragraph.id);
    if (kept.get("type") !== paragraph.type) kept.set("type", paragraph.type);
    migrateParagraphTextToYText(kept);
    updateParagraphText(kept, paragraph.text);
    return kept;
  });
  const keptMaps = new Set(ordered);
  const current = store.toArray();
  for (let index = current.length - 1; index >= 0; index--) {
    if (!keptMaps.has(current[index])) store.delete(index, 1);
  }
  const added = ordered.filter((paragraph) => !paragraph.doc);
  if (added.length) store.push(added);
  applyReadingOrder(ordered);
};
