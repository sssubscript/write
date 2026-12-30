import * as Y from "yjs";
import type { ScreenplayParagraph } from "./fdx";
import {
  anchorDeletedRuns,
  mapParagraph,
  migrateParagraphTextToYText,
  setParagraphDual,
  updateLockedPage,
  updateParagraphText,
  updateSceneDetails,
  updateYTextStyles,
  writeDeletedRuns,
  writeParagraphLayout,
  writeRevisionRuns,
} from "./project_document";
import { applyReadingOrder, type ParagraphStore } from "./project_paragraph_order";

/** The store's paragraph maps by id; when an id repeats, the first copy wins. */
const paragraphsById = (store: ParagraphStore) => {
  const byId = new Map<string, Y.Map<unknown>>();
  for (const paragraph of store.toArray()) {
    const id = String(paragraph.get("id"));
    if (!byId.has(id)) byId.set(id, paragraph);
  }
  return byId;
};

/** Gives a kept paragraph map the type, dual mark, locked page, text differences, layout, and scene details of `paragraph`. */
const reuseParagraph = (kept: Y.Map<unknown>, paragraph: ScreenplayParagraph) => {
  if (kept.get("type") !== paragraph.type) kept.set("type", paragraph.type);
  if ((kept.get("dual") === true) !== Boolean(paragraph.dual))
    setParagraphDual(kept, Boolean(paragraph.dual));
  if (!paragraph.fdxType) {
    if (kept.has("fdxType")) kept.delete("fdxType");
  } else if (kept.get("fdxType") !== paragraph.fdxType) kept.set("fdxType", paragraph.fdxType);
  updateLockedPage(kept, paragraph);
  migrateParagraphTextToYText(kept);
  updateParagraphText(kept, paragraph.text);
  const text = kept.get("text");
  if (text instanceof Y.Text) {
    updateYTextStyles(text, paragraph.styles);
    writeRevisionRuns(text, paragraph.revisions);
  }
  writeParagraphLayout(kept, paragraph);
  writeDeletedRuns(kept, paragraph.deletions);
  updateSceneDetails(kept, paragraph);
  return kept;
};

/** Deletes every paragraph map in the store that is not in `kept`. */
const deleteUnkept = (store: ParagraphStore, kept: Set<Y.Map<unknown>>) => {
  const current = store.toArray();
  for (let index = current.length - 1; index >= 0; index--) {
    if (!kept.has(current[index])) store.delete(index, 1);
  }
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
  const existing = paragraphsById(store);
  const ordered = paragraphs.map((paragraph) => {
    const kept = existing.get(paragraph.id);
    if (!kept) return mapParagraph(paragraph);
    // A version can repeat an id; later copies become new paragraphs.
    existing.delete(paragraph.id);
    return reuseParagraph(kept, paragraph);
  });
  deleteUnkept(store, new Set(ordered));
  const added = ordered.filter((paragraph) => !paragraph.doc);
  if (added.length) store.push(added);
  anchorDeletedRuns(added);
  applyReadingOrder(ordered);
};
