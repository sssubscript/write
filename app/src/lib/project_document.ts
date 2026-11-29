import * as Y from "yjs";
import type { ScreenplayParagraph } from "./fdx";
import type { Signed } from "./identity";
import type { Annotation, TextDelta } from "./project_types";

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

export const canDeleteAnnotation = (annotation: Signed<Annotation>, identityId?: string) =>
  annotation.author.id === identityId;

export const paragraphText = (paragraph: Y.Map<unknown>) => {
  const value = paragraph.get("text");
  return value instanceof Y.Text ? value.toString() : typeof value === "string" ? value : "";
};

export const updateYText = (text: Y.Text, next: string): TextDelta | null => {
  const current = text.toString();
  if (current === next) return null;
  let start = 0;
  while (start < current.length && start < next.length && current[start] === next[start]) start++;
  let currentEnd = current.length;
  let nextEnd = next.length;
  while (currentEnd > start && nextEnd > start && current[currentEnd - 1] === next[nextEnd - 1]) {
    currentEnd--;
    nextEnd--;
  }
  if (currentEnd > start) text.delete(start, currentEnd - start);
  if (nextEnd > start) text.insert(start, next.slice(start, nextEnd));
  return {
    index: start,
    deleteCount: currentEnd - start,
    insert: next.slice(start, nextEnd),
  };
};

/** Converts a paragraph stored with a plain-string `text` (older documents) to a shared Y.Text. */
export const migrateParagraphTextToYText = (paragraph: Y.Map<unknown>) => {
  const value = paragraph.get("text");
  if (value instanceof Y.Text) return;
  const text = new Y.Text();
  if (typeof value === "string" && value) text.insert(0, value);
  paragraph.set("text", text);
};

export const mapParagraph = (paragraph: ScreenplayParagraph) => {
  const map = new Y.Map<unknown>();
  const text = new Y.Text();
  if (paragraph.text) text.insert(0, paragraph.text);
  map.set("id", paragraph.id);
  map.set("type", paragraph.type);
  map.set("text", text);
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

export const readParagraph = (paragraph: Y.Map<unknown>): ScreenplayParagraph => ({
  id: String(paragraph.get("id") || crypto.randomUUID()),
  type: String(paragraph.get("type") || "action") as ScreenplayParagraph["type"],
  text: paragraphText(paragraph),
});

const annotationMoved = (annotation: Annotation, next: Annotation | undefined) =>
  !next ||
  next.start !== annotation.start ||
  next.end !== annotation.end ||
  next.quote !== annotation.quote;

/** Ids of the annotations an edit moved, re-quoted or removed, so they can be re-signed. */
export const annotationsChangedByEdit = (current: Signed<Annotation>[], next: Annotation[]) =>
  new Set(
    current
      .filter((annotation) =>
        annotationMoved(
          annotation.payload,
          next.find((candidate) => candidate.id === annotation.payload.id),
        ),
      )
      .map((annotation) => annotation.payload.id),
  );
