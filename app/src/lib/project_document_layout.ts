import type * as Y from "yjs";
import {
  type LockedPage,
  type ParagraphAlignment,
  paragraphAlignments,
  type ScreenplayParagraph,
} from "./fdx";

/** Where a scene heading's map keeps its Final Draft scene number (#455), title and summary (#461). */
export const SCENE_NUMBER_FIELD = "sceneNumber";
export const SCENE_TITLE_FIELD = "sceneTitle";
export const SCENE_SUMMARY_FIELD = "sceneSummary";

/** The locked page stored on a paragraph map, when it holds a well-formed one (#459). */
export const storedLockedPage = (paragraph: Y.Map<unknown>): LockedPage | undefined => {
  const value = paragraph.get("lockedPage") as Partial<LockedPage> | undefined;
  if (!value || typeof value.page !== "string" || typeof value.offset !== "number") return;
  return {
    page: value.page,
    offset: value.offset,
    ...(typeof value.level === "number" ? { level: value.level } : {}),
  };
};

/** Gives a paragraph map `paragraph`'s locked page, or removes the one it has. */
export const updateLockedPage = (map: Y.Map<unknown>, paragraph: ScreenplayParagraph) => {
  const next = paragraph.lockedPage;
  if (JSON.stringify(storedLockedPage(map)) === JSON.stringify(next)) return;
  if (next) map.set("lockedPage", { ...next });
  else map.delete("lockedPage");
};

/** Gives a stored `map` `paragraph`'s forced page break and alignment, clearing what it lacks (#460). */
export const writeParagraphLayout = (map: Y.Map<unknown>, paragraph: ScreenplayParagraph) => {
  const startsNewPage = paragraph.startsNewPage === true;
  if (startsNewPage && map.get("startsNewPage") !== true) map.set("startsNewPage", true);
  if (!startsNewPage && map.has("startsNewPage")) map.delete("startsNewPage");
  if (paragraph.alignment && map.get("alignment") !== paragraph.alignment)
    map.set("alignment", paragraph.alignment);
  if (!paragraph.alignment && map.has("alignment")) map.delete("alignment");
};

const storedAlignment = (value: unknown) =>
  paragraphAlignments.find((alignment): alignment is ParagraphAlignment => alignment === value);

/** The forced page break and alignment stored on `map`, set only when present. */
export const readParagraphLayout = (map: Y.Map<unknown>): Partial<ScreenplayParagraph> => {
  const layout: Partial<ScreenplayParagraph> = {};
  if (map.get("startsNewPage") === true) layout.startsNewPage = true;
  const alignment = storedAlignment(map.get("alignment"));
  if (alignment) layout.alignment = alignment;
  return layout;
};

/** Gives a paragraph map `paragraph`'s scene number, title and summary, removing ones it lacks. */
export const updateSceneDetails = (map: Y.Map<unknown>, paragraph: ScreenplayParagraph) => {
  for (const [field, value] of [
    [SCENE_NUMBER_FIELD, paragraph.sceneNumber],
    [SCENE_TITLE_FIELD, paragraph.sceneTitle],
    [SCENE_SUMMARY_FIELD, paragraph.sceneSummary],
  ] as const) {
    if (value) {
      if (map.get(field) !== value) map.set(field, value);
    } else if (map.has(field)) map.delete(field);
  }
};

export const optionalString = (map: Y.Map<unknown>, field: string) => {
  const value = map.get(field);
  return typeof value === "string" && value ? value : undefined;
};

export const sceneDetails = (paragraph: Y.Map<unknown>) => {
  const sceneNumber = optionalString(paragraph, SCENE_NUMBER_FIELD);
  const sceneTitle = optionalString(paragraph, SCENE_TITLE_FIELD);
  const sceneSummary = optionalString(paragraph, SCENE_SUMMARY_FIELD);
  return {
    ...(sceneNumber && { sceneNumber }),
    ...(sceneTitle && { sceneTitle }),
    ...(sceneSummary && { sceneSummary }),
  };
};

/** Marks a paragraph as the second speech of dual dialogue, or clears the mark. */
export const setParagraphDual = (paragraph: Y.Map<unknown>, dual: boolean) => {
  if (dual) paragraph.set("dual", true);
  else if (paragraph.has("dual")) paragraph.delete("dual");
};
