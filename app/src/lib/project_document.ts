import * as Y from "yjs";
import {
  type DeletedRun,
  type LockedPage,
  normalizeStyledRuns,
  type ParagraphAlignment,
  paragraphAlignments,
  type RevisionRun,
  type ScreenplayParagraph,
  type StyledRun,
  styledSegments,
  type TextStyle,
  textStyles,
} from "./fdx";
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

export const paragraphText = (paragraph: Y.Map<unknown>) => {
  const value = paragraph.get("text");
  return value instanceof Y.Text ? value.toString() : typeof value === "string" ? value : "";
};

/**
 * The part of a paragraph's text an edit replaced, when the editor knows it: `start`..`end` of
 * the text before the edit. Diffing the texts alone can place a replacement elsewhere when the new
 * text repeats what surrounds it, such as pasting `window.` over `door.`, which diffs as a change
 * ending before the shared `.`; that misplaces the end of a note the replacement runs past (#418).
 */
export type ReplacedRange = { start: number; end: number };

/**
 * Changes `text` to `next` with one delta. The delta covers at least `replaced`, so it matches
 * the edit the user made rather than the shortest one; without `replaced` it is the shortest.
 */
export const updateYText = (
  text: Y.Text,
  next: string,
  replaced?: ReplacedRange,
): TextDelta | null => {
  const current = text.toString();
  if (current === next) return null;
  const prefixLimit = Math.min(current.length, replaced?.start ?? current.length);
  let start = 0;
  while (start < prefixLimit && start < next.length && current[start] === next[start]) start++;
  const suffixLimit = Math.max(start, replaced?.end ?? start);
  let currentEnd = current.length;
  let nextEnd = next.length;
  while (
    currentEnd > suffixLimit &&
    nextEnd > start &&
    current[currentEnd - 1] === next[nextEnd - 1]
  ) {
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

/** Gives every paragraph in the store a shared text, for documents saved before they had one. */
export const migrateAllParagraphTextToYText = (paragraphs: Iterable<Y.Map<unknown>>) => {
  for (const paragraph of paragraphs) migrateParagraphTextToYText(paragraph);
};

/** Changes a paragraph's shared text to `next`; null when it has none or nothing changed. */
export const updateParagraphText = (
  paragraph: Y.Map<unknown>,
  next: string,
  replaced?: ReplacedRange,
) => {
  const sharedText = paragraph.get("text");
  return sharedText instanceof Y.Text ? updateYText(sharedText, next, replaced) : null;
};

/** Where a scene heading's map keeps its Final Draft scene number (#455), title and summary (#461). */
export const SCENE_NUMBER_FIELD = "sceneNumber";
export const SCENE_TITLE_FIELD = "sceneTitle";
export const SCENE_SUMMARY_FIELD = "sceneSummary";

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

/**
 * The styled ranges of a shared text, read from its formatting attributes (`bold: true` and so on).
 * Text typed into a styled range takes its styles, as Yjs inserts inherit the preceding formatting.
 */
export const yTextStyles = (text: Y.Text): StyledRun[] | undefined => {
  const runs: StyledRun[] = [];
  let index = 0;
  for (const op of text.toDelta() as { insert?: unknown; attributes?: Record<string, unknown> }[]) {
    const length = typeof op.insert === "string" ? op.insert.length : 0;
    const styles = textStyles.filter((style) => op.attributes?.[style] === true);
    if (styles.length && length) runs.push({ start: index, end: index + length, styles });
    index += length;
  }
  return normalizeStyledRuns(runs, index);
};

const sameRuns = (a: StyledRun[] | undefined, b: StyledRun[] | undefined) =>
  JSON.stringify(a ?? []) === JSON.stringify(b ?? []);

const styleAttributes = (styles: TextStyle[]) =>
  Object.fromEntries(textStyles.map((style) => [style, styles.includes(style) ? true : null]));

/** Formats a shared text with `runs`, clearing styles elsewhere; no change when they match. */
export const updateYTextStyles = (text: Y.Text, runs: StyledRun[] | undefined) => {
  const wanted = normalizeStyledRuns(runs, text.length);
  if (sameRuns(yTextStyles(text), wanted)) return;
  text.format(0, text.length, styleAttributes([]));
  for (const run of wanted ?? [])
    text.format(run.start, run.end - run.start, styleAttributes(run.styles));
};

/** Whether every character of `start`..`end` of a shared text has `style`; false for an empty range. */
export const yTextRangeHasStyle = (text: Y.Text, start: number, end: number, style: TextStyle) => {
  if (end <= start) return false;
  let index = 0;
  for (const op of text.toDelta() as { insert?: unknown; attributes?: Record<string, unknown> }[]) {
    const length = typeof op.insert === "string" ? op.insert.length : 0;
    const overlaps = index < end && index + length > start;
    if (overlaps && op.attributes?.[style] !== true) return false;
    index += length;
  }
  return index >= end;
};

/** Adds `style` to, or with `on` false removes it from, `start`..`end` of a shared text. */
export const setYTextStyle = (
  text: Y.Text,
  start: number,
  end: number,
  style: TextStyle,
  on: boolean,
) => {
  const from = Math.max(0, start);
  const to = Math.min(text.length, end);
  if (to > from) text.format(from, to - from, { [style]: on ? true : null });
};

/**
 * Gives `start`..`end` of a shared text exactly the styles of `runs`, whose offsets count from
 * `start`, clearing every other style in that range, as when pasting text copied from Write.
 */
export const restyleYTextRange = (
  text: Y.Text,
  start: number,
  end: number,
  runs: readonly StyledRun[] | undefined,
) => {
  const from = Math.max(0, start);
  const to = Math.min(text.length, end);
  if (to <= from) return;
  text.format(from, to - from, styleAttributes([]));
  for (const run of normalizeStyledRuns(runs, to - from) ?? [])
    text.format(from + run.start, run.end - run.start, styleAttributes(run.styles));
};

/**
 * Gives the text a join moved into `target` at `offset`, the text of `source` from `keptFrom` on,
 * the styles it had in `source`, rather than those of the text it now follows.
 */
export const carryJoinedStyles = (
  target: Y.Map<unknown>,
  source: Y.Map<unknown>,
  join: { keptFrom: number; offset: number },
) => {
  const targetText = target.get("text");
  const sourceText = source.get("text");
  if (!(targetText instanceof Y.Text) || !(sourceText instanceof Y.Text)) return;
  const length = Math.min(targetText.length - join.offset, sourceText.length - join.keptFrom);
  if (length <= 0) return;
  targetText.format(join.offset, length, styleAttributes([]));
  for (const run of yTextStyles(sourceText) ?? []) {
    const start = Math.max(run.start, join.keptFrom);
    const end = Math.min(run.end, join.keptFrom + length);
    if (end > start)
      targetText.format(
        join.offset + start - join.keptFrom,
        end - start,
        styleAttributes(run.styles),
      );
  }
};

const DELETIONS_FIELD = "deletions";

/**
 * A deleted run as stored on its paragraph map: `at` is its offset when stored, and `anchor`, once
 * the paragraph is in a document, a relative position in its shared text that follows later edits.
 */
type StoredDeletion = DeletedRun & { anchor?: Record<string, unknown> };

const storedDeletions = (paragraph: Y.Map<unknown>): StoredDeletion[] => {
  const stored = paragraph.get(DELETIONS_FIELD);
  if (!Array.isArray(stored)) return [];
  return stored.filter(
    (run): run is StoredDeletion =>
      !!run &&
      typeof run === "object" &&
      typeof run.text === "string" &&
      !!run.text &&
      typeof run.revision === "string" &&
      typeof run.at === "number",
  );
};

// Before the paragraph is in a document its shared text has no positions to anchor to; the stored
// offsets are used until `anchorDeletedRuns` runs.
const anchoredDeletions = (paragraph: Y.Map<unknown>, runs: StoredDeletion[]) => {
  const text = paragraph.get("text");
  if (!(text instanceof Y.Text) || !text.doc) return runs;
  return runs.map(({ at, text: deleted, revision, anchor }) => {
    if (anchor) return { at, text: deleted, revision, anchor };
    const index = Math.min(Math.max(0, at), text.length);
    const position = Y.createRelativePositionFromTypeIndex(text, index);
    return { at: index, text: deleted, revision, anchor: Y.relativePositionToJSON(position) };
  });
};

/**
 * Stores `runs` as the paragraph's deleted revision text, anchored in its shared text when the
 * paragraph is already in a document. Clears them when `runs` is empty.
 */
export const writeDeletedRuns = (paragraph: Y.Map<unknown>, runs: DeletedRun[] = []) => {
  const kept = runs
    .filter((run) => run.text)
    .map(({ at, text, revision }) => ({ at, text, revision }));
  if (!kept.length) {
    if (paragraph.has(DELETIONS_FIELD)) paragraph.delete(DELETIONS_FIELD);
    return;
  }
  paragraph.set(DELETIONS_FIELD, anchoredDeletions(paragraph, kept));
};

/** Anchors deleted runs stored before their paragraphs were added to a document. */
export const anchorDeletedRuns = (paragraphs: Iterable<Y.Map<unknown>>) => {
  for (const paragraph of paragraphs) {
    const runs = storedDeletions(paragraph);
    if (runs.some((run) => !run.anchor))
      paragraph.set(DELETIONS_FIELD, anchoredDeletions(paragraph, runs));
  }
};

/**
 * The paragraph's deleted revision text at its current offsets, in order. A run whose anchor no
 * longer resolves into the paragraph's shared text, such as after the text was replaced, is dropped.
 */
export const readDeletedRuns = (paragraph: Y.Map<unknown>): DeletedRun[] => {
  const text = paragraph.get("text");
  const length = text instanceof Y.Text ? text.length : String(text ?? "").length;
  return storedDeletions(paragraph)
    .flatMap(({ at, text: deleted, revision, anchor }) => {
      if (!anchor) return [{ at: Math.min(Math.max(0, at), length), text: deleted, revision }];
      if (!(text instanceof Y.Text) || !text.doc) return [];
      const position = Y.createAbsolutePositionFromRelativePosition(
        Y.createRelativePositionFromJSON(anchor),
        text.doc,
      );
      if (!position || position.type !== text) return [];
      return [{ at: Math.min(position.index, length), text: deleted, revision }];
    })
    .sort((a, b) => a.at - b.at);
};

export const mapParagraph = (paragraph: ScreenplayParagraph) => {
  const map = new Y.Map<unknown>();
  const text = new Y.Text();
  // A new Y.Text queues its edits until it joins a document and reports a length of 0 until then.
  let offset = 0;
  for (const segment of styledSegments(paragraph.text, paragraph.styles)) {
    if (segment.styles.length) text.insert(offset, segment.text, styleAttributes(segment.styles));
    else if (segment.text) text.insert(offset, segment.text, styleAttributes([]));
    offset += segment.text.length;
  }
  writeRevisionRuns(text, paragraph.revisions, paragraph.text.length);
  map.set("id", paragraph.id);
  map.set("type", paragraph.type);
  if (paragraph.fdxType) map.set("fdxType", paragraph.fdxType);
  map.set("text", text);
  if (paragraph.lockedPage) map.set("lockedPage", { ...paragraph.lockedPage });
  // A new map is not in a document yet, so it is only written to, never read.
  if (paragraph.startsNewPage) map.set("startsNewPage", true);
  if (paragraph.alignment) map.set("alignment", paragraph.alignment);
  if (paragraph.dual) map.set("dual", true);
  if (paragraph.sceneNumber) map.set(SCENE_NUMBER_FIELD, paragraph.sceneNumber);
  writeDeletedRuns(map, paragraph.deletions);
  if (paragraph.sceneTitle) map.set(SCENE_TITLE_FIELD, paragraph.sceneTitle);
  if (paragraph.sceneSummary) map.set(SCENE_SUMMARY_FIELD, paragraph.sceneSummary);
  return map;
};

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

const optionalString = (map: Y.Map<unknown>, field: string) => {
  const value = map.get(field);
  return typeof value === "string" && value ? value : undefined;
};

const sceneDetails = (paragraph: Y.Map<unknown>) => {
  const sceneNumber = optionalString(paragraph, SCENE_NUMBER_FIELD);
  const sceneTitle = optionalString(paragraph, SCENE_TITLE_FIELD);
  const sceneSummary = optionalString(paragraph, SCENE_SUMMARY_FIELD);
  return {
    ...(sceneNumber && { sceneNumber }),
    ...(sceneTitle && { sceneTitle }),
    ...(sceneSummary && { sceneSummary }),
  };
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

/** Marks a paragraph as the second speech of dual dialogue, or clears the mark. */
export const setParagraphDual = (paragraph: Y.Map<unknown>, dual: boolean) => {
  if (dual) paragraph.set("dual", true);
  else if (paragraph.has("dual")) paragraph.delete("dual");
};
