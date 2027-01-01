import * as Y from "yjs";
import { type ScreenplayParagraph, styledSegments } from "./fdx";
import { readDeletedRuns, writeDeletedRuns } from "./project_document_deletions";
import {
  optionalString,
  readParagraphLayout,
  SCENE_NUMBER_FIELD,
  SCENE_SUMMARY_FIELD,
  SCENE_TITLE_FIELD,
  sceneDetails,
  storedLockedPage,
} from "./project_document_layout";
import { readRevisionRuns, writeRevisionRuns } from "./project_document_revisions";
import { styleAttributes, yTextStyles } from "./project_document_styles";
import { paragraphText } from "./project_document_text";
import type { TextDelta } from "./project_types";

export {
  anchorDeletedRuns,
  readDeletedRuns,
  writeDeletedRuns,
} from "./project_document_deletions";
export {
  readParagraphLayout,
  SCENE_NUMBER_FIELD,
  SCENE_SUMMARY_FIELD,
  SCENE_TITLE_FIELD,
  setParagraphDual,
  storedLockedPage,
  updateLockedPage,
  updateSceneDetails,
  writeParagraphLayout,
} from "./project_document_layout";
export {
  carryJoinedRevisions,
  readRevisionRuns,
  writeRevisionRuns,
} from "./project_document_revisions";
export {
  carryJoinedStyles,
  restyleYTextRange,
  setYTextStyle,
  updateYTextStyles,
  yTextRangeHasStyle,
  yTextStyles,
} from "./project_document_styles";
export {
  migrateAllParagraphTextToYText,
  migrateParagraphTextToYText,
  paragraphText,
  type ReplacedRange,
  updateParagraphText,
  updateYText,
} from "./project_document_text";

export const reorderSceneParagraphs = (
  paragraphs: ScreenplayParagraph[],
  sceneId: string,
  beforeSceneId: string | null,
) => {
  const sceneStart = paragraphs.findIndex(
    (paragraph) => paragraph.id === sceneId && paragraph.type === "scene-heading",
  );
  if (sceneStart < 0 || sceneId === beforeSceneId) return paragraphs;

  const sceneEnd = paragraphs.findIndex(
    (paragraph, index) => index > sceneStart && paragraph.type === "scene-heading",
  );
  const moving = paragraphs.slice(sceneStart, sceneEnd < 0 ? undefined : sceneEnd);
  const remaining = paragraphs.filter((paragraph) => !moving.includes(paragraph));
  const insertionIndex = beforeSceneId
    ? remaining.findIndex((paragraph) => paragraph.id === beforeSceneId)
    : remaining.length;
  if (insertionIndex < 0) return paragraphs;

  const reordered = [
    ...remaining.slice(0, insertionIndex),
    ...moving,
    ...remaining.slice(insertionIndex),
  ];
  return reordered.every((paragraph, index) => paragraph === paragraphs[index])
    ? paragraphs
    : reordered;
};

export const parseStoredGenres = (value?: string) => {
  try {
    const parsed = JSON.parse(value || "[]");
    return Array.isArray(parsed)
      ? parsed.filter((genre): genre is string => typeof genre === "string")
      : [];
  } catch {
    return [];
  }
};

/** The paragraph's text as a new shared text, with its styles and revision sets. */
const styledYText = (paragraph: ScreenplayParagraph) => {
  const text = new Y.Text();
  // A new Y.Text queues its edits until it joins a document and reports a length of 0 until then.
  let offset = 0;
  for (const segment of styledSegments(paragraph.text, paragraph.styles)) {
    if (segment.text) text.insert(offset, segment.text, styleAttributes(segment.styles));
    offset += segment.text.length;
  }
  writeRevisionRuns(text, paragraph.revisions, paragraph.text.length);
  return text;
};

const setIfPresent = (map: Y.Map<unknown>, field: string, value: unknown) => {
  if (value) map.set(field, value);
};

export const mapParagraph = (paragraph: ScreenplayParagraph) => {
  const map = new Y.Map<unknown>();
  map.set("id", paragraph.id);
  map.set("type", paragraph.type);
  setIfPresent(map, "fdxType", paragraph.fdxType);
  map.set("text", styledYText(paragraph));
  setIfPresent(map, "lockedPage", paragraph.lockedPage && { ...paragraph.lockedPage });
  // A new map is not in a document yet, so it is only written to, never read.
  setIfPresent(map, "startsNewPage", paragraph.startsNewPage);
  setIfPresent(map, "alignment", paragraph.alignment);
  setIfPresent(map, "dual", paragraph.dual);
  setIfPresent(map, SCENE_NUMBER_FIELD, paragraph.sceneNumber);
  writeDeletedRuns(map, paragraph.deletions);
  setIfPresent(map, SCENE_TITLE_FIELD, paragraph.sceneTitle);
  setIfPresent(map, SCENE_SUMMARY_FIELD, paragraph.sceneSummary);
  return map;
};

/** The pending edit to sign, or null when nothing changed since the paragraph was last committed. */
export const committableEdit = (
  before: string | undefined,
  after: string | undefined,
  changes: TextDelta[] | undefined,
) => {
  if (before === undefined || after === undefined || !changes?.length) return null;
  return before === after ? null : { before, after, changes };
};

/** A paragraph as read from the store; `styles` is only present when some text is styled. */
export const readParagraph = (paragraph: Y.Map<unknown>): ScreenplayParagraph => {
  const fdxType = optionalString(paragraph, "fdxType");
  const value = paragraph.get("text");
  const styles = value instanceof Y.Text ? yTextStyles(value) : undefined;
  const lockedPage = storedLockedPage(paragraph);
  const read: ScreenplayParagraph = {
    id: String(paragraph.get("id") || crypto.randomUUID()),
    type: String(paragraph.get("type") || "action") as ScreenplayParagraph["type"],
    text: paragraphText(paragraph),
    ...(paragraph.get("dual") === true ? { dual: true } : {}),
    ...(fdxType && { fdxType }),
    ...readParagraphLayout(paragraph),
    ...sceneDetails(paragraph),
    ...(lockedPage ? { lockedPage } : {}),
  };
  const revisions = value instanceof Y.Text ? readRevisionRuns(value) : [];
  const deletions = readDeletedRuns(paragraph);
  return {
    ...read,
    ...(styles ? { styles } : {}),
    ...(revisions.length ? { revisions } : {}),
    ...(deletions.length ? { deletions } : {}),
  };
};
