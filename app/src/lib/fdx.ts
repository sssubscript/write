import { dualDialogueLayout } from "./dual_dialogue";
import { readTitlePage, serializeTitlePage, type TitlePageLine } from "./fdx_title_page";

export type ParagraphType =
  | "scene-heading"
  | "action"
  | "character"
  | "parenthetical"
  | "dialogue"
  | "transition"
  | "shot"
  | "general"
  | "new-act"
  | "end-of-act"
  | "lyrics";

/** Text from `start` up to `end` (character offsets) that belongs to Final Draft revision set `revision`. */
export type RevisionRun = { start: number; end: number; revision: string };

/**
 * A page Final Draft locked for production (#459): its printed number, such as "12" or "12A",
 * starts at `offset` characters into this paragraph. `level` is Final Draft's lock level.
 */
export type LockedPage = { page: string; offset: number; level?: number };

/** A paragraph's horizontal alignment when it overrides its element's default (#460). */
export type ParagraphAlignment = "left" | "center" | "right" | "full";

export const paragraphAlignments: readonly ParagraphAlignment[] = [
  "left",
  "center",
  "right",
  "full",
];

/** Inline emphasis Final Draft stores in a `<Text>` run's `Style` attribute. */
export type TextStyle = "bold" | "italic" | "underline" | "strikeout" | "allcaps";

/** A range of a paragraph's text, `start` to `end`, with the styles it is shown in. */
export type StyledRun = { start: number; end: number; styles: TextStyle[] };

/**
 * Text Final Draft keeps as removed in revision set `revision` (`<DeletedText>`), shown struck
 * through at character offset `at` of the paragraph's text. It is not part of the text itself.
 */
export type DeletedRun = { at: number; text: string; revision: string };

export type ScreenplayParagraph = {
  id: string;
  type: ParagraphType;
  text: string;
  /** On a character paragraph: its speech stands beside the speech before it (dual dialogue). */
  dual?: boolean;
  /** The locked page that starts in this paragraph, from an imported Final Draft file. */
  lockedPage?: LockedPage;
  /** Final Draft's `StartsNewPage`: the paragraph always begins a new page. */
  startsNewPage?: boolean;
  /** Final Draft's `Alignment`, kept when the file sets it. */
  alignment?: ParagraphAlignment;
  /**
   * The Final Draft element type name of an imported paragraph whose type Write doesn't
   * support, such as `Cast List`. Such a paragraph is edited as Action and exported under
   * this name again; changing its type drops the name.
   */
  fdxType?: string;
  /**
   * A scene heading's own number from an imported Final Draft file (`Number`, such as `12A`).
   * Kept as written so locked and lettered numbers survive a round trip; absent when unnumbered.
   */
  sceneNumber?: string;
  /** Revised runs, in order and not overlapping; absent when no text is revised. */
  revisions?: RevisionRun[];
  /** Deleted revision text, in order of position; absent when there is none. */
  deletions?: DeletedRun[];
  /** A scene heading's title, from Final Draft's Scene Properties (#461). */
  sceneTitle?: string;
  /** A scene heading's summary, one line per summary paragraph (#461). */
  sceneSummary?: string;
  /** Styled ranges of `text`, sorted and non-overlapping; absent when the text is all plain. */
  styles?: StyledRun[];
};

/** A Final Draft production revision set, such as "Blue Rev." marked `*`. */
export type RevisionSet = { id: string; name: string; mark: string; color: string; style: string };

/** A script's revision sets and the one new edits belong to in Final Draft. */
export type RevisionSets = { activeSet: string | null; sets: RevisionSet[] };

const alignmentOf = (value: string | null): ParagraphAlignment | undefined => {
  const alignment = value?.trim().toLowerCase();
  return paragraphAlignments.find((candidate) => candidate === alignment);
};

/** The layout attributes of `element` that Write keeps, set only when present. */
const paragraphLayout = (element: Element): Partial<ScreenplayParagraph> => {
  const layout: Partial<ScreenplayParagraph> = {};
  if (element.getAttribute("StartsNewPage")?.trim().toLowerCase() === "yes")
    layout.startsNewPage = true;
  const alignment = alignmentOf(element.getAttribute("Alignment"));
  if (alignment) layout.alignment = alignment;
  return layout;
};

const finalDraftAlignment: Record<ParagraphAlignment, string> = {
  left: "Left",
  center: "Center",
  right: "Right",
  full: "Full",
};

const layoutAttributes = (paragraph: ScreenplayParagraph) =>
  `${paragraph.alignment ? ` Alignment="${finalDraftAlignment[paragraph.alignment]}"` : ""}${
    paragraph.startsNewPage ? ' StartsNewPage="Yes"' : ""
  }`;

/** Every inline style, in the order Final Draft writes them in a `Style` attribute. */
export const textStyles: TextStyle[] = ["bold", "italic", "underline", "strikeout", "allcaps"];

const finalDraftStyle: Record<TextStyle, string> = {
  bold: "Bold",
  italic: "Italic",
  underline: "Underline",
  strikeout: "Strikeout",
  allcaps: "AllCaps",
};

/** The known styles in a `Style` attribute such as `Bold+Underline`, in `textStyles` order. */
export const parseStyleAttribute = (value: string | null): TextStyle[] => {
  const names = new Set(
    (value || "")
      .split("+")
      .map((name) => name.trim().toLowerCase())
      .filter(Boolean),
  );
  return textStyles.filter((style) => names.has(style));
};

/**
 * `runs` cleaned up: clipped to `length`, empty runs and runs without styles dropped, sorted, and
 * adjacent runs with the same styles merged. Overlapping runs keep the later run's styles where
 * they overlap. Returns undefined when nothing styled is left.
 */
export const normalizeStyledRuns = (
  runs: readonly StyledRun[] | undefined,
  length: number,
): StyledRun[] | undefined => {
  if (!runs?.length) return undefined;
  const perCharacter: (string | undefined)[] = new Array(length);
  for (const run of runs) {
    const styles = textStyles.filter((style) => run.styles.includes(style));
    const key = styles.length ? styles.join("+") : undefined;
    for (let index = Math.max(0, run.start); index < Math.min(length, run.end); index++)
      perCharacter[index] = key;
  }
  const merged: StyledRun[] = [];
  let index = 0;
  while (index < length) {
    const key = perCharacter[index];
    let end = index + 1;
    while (end < length && perCharacter[end] === key) end++;
    if (key) merged.push({ start: index, end, styles: key.split("+") as TextStyle[] });
    index = end;
  }
  return merged.length ? merged : undefined;
};

/** The text split at every style change, each part with its styles (empty when plain). */
export const styledSegments = (text: string, runs: readonly StyledRun[] | undefined) => {
  const segments: { text: string; styles: TextStyle[] }[] = [];
  let index = 0;
  for (const run of normalizeStyledRuns(runs, text.length) ?? []) {
    if (run.start > index) segments.push({ text: text.slice(index, run.start), styles: [] });
    segments.push({ text: text.slice(run.start, run.end), styles: run.styles });
    index = run.end;
  }
  if (index < text.length || !segments.length)
    segments.push({ text: text.slice(index), styles: [] });
  return segments;
};

/** The styled ranges of `start`..`end` of a text, counted from `start`; undefined when plain. */
export const sliceStyledRuns = (
  runs: readonly StyledRun[] | undefined,
  start: number,
  end: number,
): StyledRun[] | undefined =>
  normalizeStyledRuns(
    runs?.map((run) => ({ ...run, start: run.start - start, end: run.end - start })),
    Math.max(0, end - start),
  );

export const paragraphTypes: { value: ParagraphType; label: string }[] = [
  { value: "scene-heading", label: "Scene heading" },
  { value: "action", label: "Action" },
  { value: "character", label: "Character" },
  { value: "dialogue", label: "Dialogue" },
  { value: "parenthetical", label: "Parenthetical" },
  { value: "transition", label: "Transition" },
  { value: "shot", label: "Shot" },
  { value: "general", label: "General" },
  { value: "new-act", label: "New act" },
  { value: "end-of-act", label: "End of act" },
  { value: "lyrics", label: "Lyrics" },
];

/** The name the page shows for a paragraph's type, keeping an imported Final Draft name. */
export const paragraphTypeLabel = (paragraph: Pick<ScreenplayParagraph, "type" | "fdxType">) =>
  (paragraph.type === "action" && paragraph.fdxType) ||
  paragraphTypes.find((item) => item.value === paragraph.type)?.label;

/** The types Tab and Shift+Tab cycle through; act breaks and lyrics are set from the menus. */
const typeOrder: ParagraphType[] = [
  "scene-heading",
  "action",
  "character",
  "dialogue",
  "parenthetical",
  "transition",
  "shot",
  "general",
];

export const nextParagraphType = (type: ParagraphType): ParagraphType => {
  switch (type) {
    case "scene-heading":
    case "transition":
    case "shot":
      return "action";
    case "character":
    case "parenthetical":
      return "dialogue";
    case "new-act":
      return "scene-heading";
    case "end-of-act":
      return "new-act";
    case "dialogue":
    case "general":
    case "action":
    case "lyrics":
      return "action";
  }
};

/** The element type after `type` (Tab), or before it when `step` is -1 (Shift+Tab). */
export const cycleParagraphType = (type: ParagraphType, step: 1 | -1 = 1): ParagraphType => {
  const index = typeOrder.indexOf(type);
  // Types outside the cycle step to its first or last type.
  if (index < 0) return typeOrder.at(step === 1 ? 0 : -1) as ParagraphType;
  return typeOrder[(index + step + typeOrder.length) % typeOrder.length];
};

const typeMap: Record<string, ParagraphType> = {
  "scene heading": "scene-heading",
  slugline: "scene-heading",
  action: "action",
  character: "character",
  parenthetical: "parenthetical",
  dialogue: "dialogue",
  transition: "transition",
  shot: "shot",
  general: "general",
  "new act": "new-act",
  "end of act": "end-of-act",
  lyrics: "lyrics",
};

const finalDraftType: Record<ParagraphType, string> = {
  "scene-heading": "Scene Heading",
  action: "Action",
  character: "Character",
  parenthetical: "Parenthetical",
  dialogue: "Dialogue",
  transition: "Transition",
  shot: "Shot",
  general: "General",
  "new-act": "New Act",
  "end-of-act": "End of Act",
  lyrics: "Lyrics",
};

// Final Draft's own names for its element types, matched without regard to case or spacing.
const typeKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

/** The paragraph type and, for a type Write doesn't support, the name to export it under. */
function importedType(name: string | null): Pick<ScreenplayParagraph, "type" | "fdxType"> {
  const original = (name || "").trim().replace(/\s+/g, " ");
  const type = typeMap[typeKey(original || "Action")];
  return type ? { type } : { type: "action", fdxType: original };
}

/** The Final Draft element type to export `paragraph` under. */
export const exportedFdxType = (paragraph: Pick<ScreenplayParagraph, "type" | "fdxType">) =>
  paragraph.type === "action" && paragraph.fdxType
    ? paragraph.fdxType
    : finalDraftType[paragraph.type];

const id = () => crypto.randomUUID();

const childrenNamed = (element: Element, name: string) =>
  Array.from(element.children).filter((child) => child.localName.toLowerCase() === name);

type ContentParagraph = { element: Element; dual: boolean };

// Final Draft writes dual dialogue either directly under <Content> or wrapped in an
// untyped <Paragraph>; in both cases the speeches are the inner paragraphs, in order,
// and the second character starts the speech printed beside the first.
const dualDialogueParagraphs = (block: Element): ContentParagraph[] => {
  let characters = 0;
  return childrenNamed(block, "paragraph").map((element) => {
    const isCharacter = (element.getAttribute("Type") || "").trim().toLowerCase() === "character";
    if (isCharacter) characters += 1;
    return { element, dual: isCharacter && characters === 2 };
  });
};

function contentParagraphs(element: Element): ContentParagraph[] {
  const name = element.localName.toLowerCase();
  if (name === "dualdialogue") return dualDialogueParagraphs(element);
  if (name !== "paragraph") return [];
  const dual = childrenNamed(element, "dualdialogue");
  if (dual.length === 0) return [{ element, dual: false }];
  return dual.flatMap(dualDialogueParagraphs);
}

const xmlEncoding = /^<\?xml\s[^>]*?\bencoding\s*=\s*["']([A-Za-z][\w.:-]*)["']/;

function sniffedEncoding(bytes: Uint8Array): { encoding: string; declared: boolean } {
  const [a, b, c] = bytes;
  if (a === 0xef && b === 0xbb && c === 0xbf) return { encoding: "utf-8", declared: false };
  if (a === 0xff && b === 0xfe) return { encoding: "utf-16le", declared: false };
  if (a === 0xfe && b === 0xff) return { encoding: "utf-16be", declared: false };
  // UTF-16 without a byte order mark starts with "<" as two bytes.
  if (a === 0x3c && b === 0x00) return { encoding: "utf-16le", declared: false };
  if (a === 0x00 && b === 0x3c) return { encoding: "utf-16be", declared: false };
  // Every other encoding XML allows keeps the declaration ASCII-readable.
  const prologue = String.fromCharCode(...bytes.subarray(0, 256));
  const declaredEncoding = xmlEncoding.exec(prologue)?.[1];
  // A UTF-16 declaration on single-byte text is wrong; treat it as the UTF-8 default.
  if (!declaredEncoding || /^utf-?16/i.test(declaredEncoding))
    return { encoding: "utf-8", declared: false };
  return { encoding: declaredEncoding, declared: true };
}

/**
 * Decodes a Final Draft file's bytes the way an XML parser would: a byte order mark wins,
 * then the XML declaration's `encoding`, then UTF-8. Throws rather than returning text with
 * replacement characters when the encoding is unsupported or the bytes do not match it.
 */
export function decodeFdx(data: ArrayBuffer | Uint8Array): string {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const { encoding, declared } = sniffedEncoding(bytes);
  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(encoding, { fatal: true });
  } catch {
    throw new Error(`This Final Draft file uses an unsupported text encoding (${encoding}).`);
  }
  try {
    return decoder.decode(bytes);
  } catch {
    throw new Error(
      declared
        ? `This Final Draft file is not valid ${encoding} text.`
        : "This Final Draft file is not valid UTF-8 text. If it uses another encoding, declare it in the file's XML declaration.",
    );
  }
}

/** A parsed Final Draft file: its paragraphs, the title and the rest of its title page, and its revision sets. */
export type FdxDocument = {
  paragraphs: ScreenplayParagraph[];
  /** The title the title page names, or null when it has none. */
  title: string | null;
  /** The title page text after the title. */
  titlePage: TitlePageLine[];
  /** Script notes, as Write notes on `paragraphs` (#457). */
  notes: FdxNote[];
  /** The revision sets the file defines, or null when it has none. */
  revisions: RevisionSets | null;
};

export function parseFdx(xml: string): ScreenplayParagraph[] {
  return parseFdxDocument(xml).paragraphs;
}

/** A Final Draft file's paragraphs, title page and revision sets. */
export function parseFdxDocument(xml: string): FdxDocument {
  const document = new DOMParser().parseFromString(xml, "application/xml");
  if (
    document.querySelector("parsererror") ||
    document.documentElement.localName !== "FinalDraft"
  ) {
    throw new Error("This file is not a valid Final Draft document.");
  }

  const root = document.documentElement;
  const { title, lines } = readTitlePage(root);
  const content = childrenNamed(root, "content")[0];
  const revisions = parseRevisionSets(childrenNamed(root, "revisions")[0]);
  const { paragraphs, notes } = content ? readParagraphs(content) : { paragraphs: [], notes: [] };
  return { paragraphs, title, titlePage: lines, notes, revisions };
}

/**
 * A Final Draft script note as a Write note: its text, and the paragraph text range it marks.
 * `quote` is the marked text.
 */
export type FdxNote = {
  paragraphId: string;
  start: number;
  end: number;
  quote: string;
  body: string;
};

/** A note found in a paragraph: its text and where it sits among the paragraph's text runs. */
type PlacedNote = { body: string; start: number; end: number };

type ParsedParagraph = { paragraph: ScreenplayParagraph; notes: PlacedNote[] };

const isTextNode = (node: Node) => node.nodeType === 3 || node.nodeType === 4;

const isNamed = (node: Node, name: string) =>
  node.nodeType === 1 && (node as Element).localName.toLowerCase() === name;

// A script note holds its own paragraphs; each becomes a line of the Write note.
const noteBody = (note: Element) => {
  const lines = childrenNamed(note, "paragraph").map((paragraph) =>
    childrenNamed(paragraph, "text")
      .map((text) => text.textContent || "")
      .join(""),
  );
  return (lines.length ? lines.join("\n") : note.textContent || "").trim();
};

/**
 * The paragraph's text runs (its <Text> elements, or its own text nodes when it has none) and
 * the script notes among them. A note marks the run after it, or the run before it when it
 * comes last, which is how `serializeFdx` writes a note back out.
 */
function paragraphRuns(element: Element) {
  const hasTextElements = childrenNamed(element, "text").length > 0;
  const runs: { start: number; end: number }[] = [];
  const markers: { body: string; run: number }[] = [];
  let offset = 0;
  for (const node of Array.from(element.childNodes)) {
    if (isNamed(node, "scriptnote")) {
      const body = noteBody(node as Element);
      if (body) markers.push({ body, run: runs.length });
      continue;
    }
    const isRun = hasTextElements ? isNamed(node, "text") : isTextNode(node);
    const length = isRun ? (node.textContent || "").length : 0;
    if (!length) continue;
    runs.push({ start: offset, end: offset + length });
    offset += length;
  }
  return { runs, markers };
}

// A paragraph's text joined from its <Text> runs, with the ranges whose run has a `Style`.
function styledParagraphText(element: Element) {
  const runs = Array.from(element.children).filter(
    (child) => child.localName.toLowerCase() === "text",
  );
  let text = "";
  const styled: StyledRun[] = [];
  for (const run of runs) {
    const runText = run.textContent || "";
    const styles = parseStyleAttribute(run.getAttribute("Style"));
    if (styles.length && runText)
      styled.push({ start: text.length, end: text.length + runText.length, styles });
    text += runText;
  }
  if (!text) return { text: directText(element), styles: undefined };
  return { text, styles: normalizeStyledRuns(styled, text.length) };
}

function parseParagraph(element: Element): ParsedParagraph {
  const { text, styles } = styledParagraphText(element);
  const revisions = paragraphRevisions(element);
  const deletions = paragraphDeletions(element);
  const paragraph: ScreenplayParagraph = {
    id: id(),
    ...importedType(element.getAttribute("Type")),
    text,
    ...(styles && { styles }),
    ...paragraphLayout(element),
    ...(revisions.length ? { revisions } : {}),
    ...(deletions.length ? { deletions } : {}),
  };
  const { runs, markers } = paragraphRuns(element);
  const notes = markers.map(({ body, run }) => {
    const marked = runs[Math.min(run, runs.length - 1)];
    // directText() drops whitespace-only text, so a note there has no text to mark yet.
    return marked && paragraph.text ? { body, ...marked } : { body, start: 0, end: 0 };
  });
  return {
    paragraph:
      paragraph.type === "scene-heading"
        ? { ...paragraph, ...sceneProperties(element) }
        : paragraph,
    notes,
  };
}

/**
 * Notes on a paragraph with no text (which an empty action paragraph's import drops) mark the
 * next paragraph with text instead, or the last one when none follows, so no note is lost.
 */
function placeNotes(parsed: ParsedParagraph[], kept: ScreenplayParagraph[]): FdxNote[] {
  const keptIds = new Set(kept.map((paragraph) => paragraph.id));
  const hasText = (paragraph: ScreenplayParagraph) =>
    keptIds.has(paragraph.id) && paragraph.text.length > 0;
  const notes: FdxNote[] = [];
  let orphans: string[] = [];
  const mark = (paragraph: ScreenplayParagraph, body: string, start: number, end: number) =>
    notes.push({
      paragraphId: paragraph.id,
      start,
      end,
      quote: paragraph.text.slice(start, end),
      body,
    });
  for (const { paragraph, notes: placed } of parsed) {
    if (!hasText(paragraph)) {
      orphans.push(...placed.map((note) => note.body));
      continue;
    }
    for (const body of orphans) mark(paragraph, body, 0, paragraph.text.length);
    orphans = [];
    for (const note of placed) mark(paragraph, note.body, note.start, note.end);
  }
  const last = kept.filter(hasText).at(-1);
  if (last) for (const body of orphans) mark(last, body, 0, last.text.length);
  return notes;
}

function readParagraphs(content: Element) {
  // File UUIDs are ignored: hand-edited or merged files often repeat them, and
  // duplicate ids make edits land in the wrong paragraph.
  const parsed = Array.from(content.children)
    .flatMap(contentParagraphs)
    .map(({ element, dual }) => {
      const result = parseParagraph(element);
      if (dual) result.paragraph.dual = true;
      return result;
    });
  const all = parsed.map(({ paragraph }) => paragraph);
  attachLockedPages(all, lockedPageElements(content.ownerDocument.documentElement));
  const paragraphs = all.filter((paragraph, index) => {
    if (paragraph.text.trim() || paragraph.type !== "action") return true;
    // A dropped blank paragraph hands its locked page to the next paragraph.
    const next = all[index + 1];
    if (paragraph.lockedPage && next && !next.lockedPage)
      next.lockedPage = { ...paragraph.lockedPage, offset: 0 };
    return false;
  });
  return { paragraphs, notes: placeNotes(parsed, paragraphs) };
}

type LockedPagePosition = LockedPage & { position: number };

// <LockedPages> holds each locked page's number and where it starts, as a character position in
// the script: every paragraph's text followed by one separator character.
function lockedPageElements(root: Element): LockedPagePosition[] {
  const list = Array.from(root.children).find(
    (child) => child.localName.toLowerCase() === "lockedpages",
  );
  if (!list) return [];
  return childrenNamed(list, "lockedpage")
    .flatMap((element) => {
      const page = (element.getAttribute("PageNumber") || "").trim();
      const position = Number(element.getAttribute("Position"));
      const level = Number(element.getAttribute("LockLevel") || 0);
      if (!page || !Number.isInteger(position) || position < 0) return [];
      return [{ page, offset: 0, position, ...(level > 0 ? { level } : {}) }];
    })
    .sort((a, b) => a.position - b.position);
}

const paragraphStarts = (texts: string[]) => {
  let position = 0;
  return texts.map((text) => {
    const start = position;
    position += text.length + 1;
    return start;
  });
};

// Gives each locked page to the paragraph it starts in. Write breaks pages between paragraphs
// only, so a second lock in the same paragraph, or one past the end of the script, is dropped.
function attachLockedPages(paragraphs: ScreenplayParagraph[], locks: LockedPagePosition[]) {
  const starts = paragraphStarts(paragraphs.map(({ text }) => text));
  let index = 0;
  for (const { position, ...lock } of locks) {
    while (index + 1 < starts.length && starts[index + 1] <= position) index += 1;
    const paragraph = paragraphs[index];
    const offset = position - starts[index];
    if (!paragraph || paragraph.lockedPage || offset > paragraph.text.length) continue;
    paragraph.lockedPage = { ...lock, offset };
  }
}

// The revised runs of a paragraph's <Text> children, by their RevisionID.
function paragraphRevisions(element: Element): RevisionRun[] {
  return revisionRuns(
    childrenNamed(element, "text").map((child) => ({
      text: child.textContent || "",
      revision: child.getAttribute("RevisionID")?.trim() || "",
    })),
  );
}

// A paragraph's <DeletedText> runs, each at the offset of the <Text> that follows it.
function paragraphDeletions(element: Element): DeletedRun[] {
  const deletions: DeletedRun[] = [];
  let offset = 0;
  for (const child of Array.from(element.children)) {
    const text = child.textContent || "";
    if (isNamed(child, "text")) offset += text.length;
    else if (isNamed(child, "deletedtext") && text)
      deletions.push({
        at: offset,
        text,
        revision: child.getAttribute("RevisionID")?.trim() || "",
      });
  }
  return deletions;
}

// Adjacent runs of the same revision set, such as a bold word inside revised text, merge into one.
function revisionRuns(runs: { text: string; revision: string }[]) {
  const revisions: RevisionRun[] = [];
  let offset = 0;
  for (const { text, revision } of runs) {
    const start = offset;
    offset += text.length;
    if (!revision || !text) continue;
    const last = revisions.at(-1);
    if (last && last.end === start && last.revision === revision) last.end = offset;
    else revisions.push({ start, end: offset, revision });
  }
  return revisions;
}

function parseRevisionSets(element: Element | undefined): RevisionSets | null {
  if (!element) return null;
  const sets = childrenNamed(element, "revision")
    .map((revision) => ({
      id: revision.getAttribute("ID")?.trim() || "",
      name: revision.getAttribute("Name") || "",
      mark: revision.getAttribute("Mark") || "",
      color: revision.getAttribute("Color") || "",
      style: revision.getAttribute("Style") || "",
    }))
    .filter((set) => set.id);
  const activeSet = element.getAttribute("ActiveSet")?.trim() || null;
  return sets.length || activeSet ? { activeSet, sets } : null;
}

const paragraphText = (element: Element) =>
  childrenNamed(element, "text")
    .map((child) => child.textContent || "")
    .join("") || directText(element);

/**
 * A scene heading's `Number` and the title and summary in its <SceneProperties>, leaving out
 * empty ones.
 */
function sceneProperties(
  heading: Element,
): Pick<ScreenplayParagraph, "sceneNumber" | "sceneTitle" | "sceneSummary"> {
  const number = heading.getAttribute("Number")?.trim();
  const numbered = number ? { sceneNumber: number } : {};
  const [properties] = childrenNamed(heading, "sceneproperties");
  if (!properties) return numbered;
  const title = properties.getAttribute("Title")?.trim();
  const summary = childrenNamed(properties, "summary")
    .flatMap((block) => childrenNamed(block, "paragraph"))
    .map(paragraphText)
    .join("\n")
    .trim();
  return {
    ...numbered,
    ...(title && { sceneTitle: title }),
    ...(summary && { sceneSummary: summary }),
  };
}

// Paragraphs nest Final Draft metadata (scene summaries, arc beats, script
// notes) in child elements, so a paragraph without <Text> falls back to its
// own text nodes only. Whitespace between elements is formatting, not text.
function directText(element: Element) {
  const text = Array.from(element.childNodes)
    .filter(isTextNode)
    .map((node) => node.nodeValue || "")
    .join("");
  return text.trim() ? text : "";
}

// Characters outside the XML 1.0 Char production: C0 controls other than tab, newline and
// carriage return, U+FFFE, U+FFFF, and lone surrogates. No character reference can hold them.
const xmlForbidden =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/**
 * `text` without the characters an XML file cannot hold (#438). Vertical tab, Word's manual
 * line break, and form feed, the page break of extracted PDF text, become line breaks; the
 * rest are dropped, since they show as nothing in the editor. Carriage returns become line
 * breaks too: XML parsers read a raw `\r\n` or `\r` back as `\n` (#450), so keeping them would
 * make an exported file import with different text.
 */
export const xmlSafeText = (text: string) =>
  text.replace(/\r\n?|[\u000B\u000C]/g, "\n").replace(xmlForbidden, "");

const escapeXml = (value: string) =>
  xmlSafeText(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");

/** The `Number` attribute for a numbered scene heading, or nothing. */
const numberAttribute = (paragraph: ScreenplayParagraph) =>
  paragraph.type === "scene-heading" && paragraph.sceneNumber
    ? ` Number="${escapeXml(paragraph.sceneNumber)}"`
    : "";

/** A scene heading's <SceneProperties>, or nothing when it has no title or summary. */
function serializeSceneProperties(paragraph: ScreenplayParagraph) {
  if (paragraph.type !== "scene-heading") return "";
  const title = paragraph.sceneTitle?.trim();
  const summary = paragraph.sceneSummary?.trim();
  if (!title && !summary) return "";
  const titleAttribute = title ? ` Title="${escapeXml(title)}"` : "";
  const summaryElement = summary
    ? `<Summary>${summary
        .split("\n")
        .map((line) => `<Paragraph><Text>${escapeXml(line)}</Text></Paragraph>`)
        .join("")}</Summary>`
    : "";
  return `<SceneProperties${titleAttribute}>${summaryElement}</SceneProperties>`;
}

function serializeRevisionSets(revisions: RevisionSets | null | undefined) {
  if (!revisions || (!revisions.sets.length && !revisions.activeSet)) return "";
  const active = revisions.activeSet ? ` ActiveSet="${escapeXml(revisions.activeSet)}"` : "";
  const sets = revisions.sets
    .map(
      (set) =>
        `    <Revision Color="${escapeXml(set.color)}" ID="${escapeXml(set.id)}" Mark="${escapeXml(set.mark)}" Name="${escapeXml(set.name)}" Style="${escapeXml(set.style)}"/>\n`,
    )
    .join("");
  return `  <Revisions${active}>\n${sets}  </Revisions>\n`;
}

/** The title page an export writes: the script's title, then the rest kept from an import. */
export type ExportTitlePage = { title: string; lines: TitlePageLine[] };

/** A note to write back as a script note: its text and the range of its paragraph it marks. */
export type FdxExportNote = Pick<FdxNote, "paragraphId" | "start" | "end" | "body">;

const deletedText = ({ text, revision }: DeletedRun) =>
  `<DeletedText${revision ? ` RevisionID="${escapeXml(revision)}"` : ""}>${escapeXml(text)}</DeletedText>`;

const scriptNote = (body: string) =>
  `<ScriptNote>${body
    .split("\n")
    .map((line) => `<Paragraph><Text>${escapeXml(line)}</Text></Paragraph>`)
    .join("")}</ScriptNote>`;

const textRun = (text: string, styles: readonly TextStyle[] = [], revision?: string) => {
  const style = styles.length
    ? ` Style="${styles.map((name) => finalDraftStyle[name]).join("+")}"`
    : "";
  const revised = revision ? ` RevisionID="${escapeXml(revision)}"` : "";
  return `<Text${style}${revised}>${escapeXml(text)}</Text>`;
};

// One <Text> run per styled range, with its `Style`; plain text between them gets plain runs.
const textRuns = (paragraph: ScreenplayParagraph) =>
  styledSegments(paragraph.text, paragraph.styles)
    .map(({ text, styles }) => textRun(text, styles))
    .join("");

/**
 * A paragraph's <Text> runs with each note's <ScriptNote> just before the text it marks, split
 * so that text is a run of its own. A note that marks nothing comes after the paragraph's text.
 * Runs are also split where the text's styles or revision set change, each with its `Style` and
 * `RevisionID`, and where deleted revision text sits, which is written as <DeletedText> there.
 */
function paragraphBody(paragraph: ScreenplayParagraph, notes: FdxExportNote[]) {
  const { text, revisions = [], deletions = [] } = paragraph;
  if (!notes.length && !revisions.length && !deletions.length) return textRuns(paragraph);
  const clamp = (value: number) => Math.max(0, Math.min(text.length, value));
  const deleted = deletions
    .filter((run) => run.text)
    .map((run) => ({ ...run, at: clamp(run.at) }))
    .sort((left, right) => left.at - right.at);
  const placed = notes
    .map((note) => ({ ...note, start: clamp(note.start), end: clamp(note.end) }))
    .map((note) =>
      note.end > note.start ? note : { ...note, start: text.length, end: text.length },
    );
  const styled = normalizeStyledRuns(paragraph.styles, text.length) ?? [];
  const stylesAt = (offset: number) =>
    styled.find((run) => run.start <= offset && offset < run.end)?.styles ?? [];
  const revised = revisions
    .map((run) => ({ ...run, start: clamp(run.start), end: clamp(run.end) }))
    .filter((run) => run.revision && run.end > run.start);
  const revisionAt = (offset: number) =>
    revised.find((run) => run.start <= offset && offset < run.end)?.revision;
  const boundaries = [
    ...new Set([
      0,
      text.length,
      ...placed.flatMap((note) => [note.start, note.end]),
      ...styled.flatMap((run) => [run.start, run.end]),
      ...revised.flatMap((run) => [run.start, run.end]),
      ...deleted.map((run) => run.at),
    ]),
  ].sort((left, right) => left - right);
  let body = "";
  let hasText = false;
  // Neighbouring pieces with the same styles and revision stay one run unless a note marks the
  // boundary between them, so overlapping revised ranges don't split a run in two.
  let run = { text: "", key: "", styles: [] as readonly TextStyle[], revision: "" };
  const flush = () => {
    if (run.text) body += textRun(run.text, run.styles, run.revision || undefined);
    if (run.text) hasText = true;
    run = { text: "", key: "", styles: [], revision: "" };
  };
  for (const [index, start] of boundaries.entries()) {
    const deletedHere = deleted.filter((run) => run.at === start);
    if (deletedHere.length || placed.some((note) => note.start === start || note.end === start))
      flush();
    for (const run of deletedHere) body += deletedText(run);
    for (const note of placed) if (note.start === start) body += scriptNote(note.body);
    const end = boundaries[index + 1];
    if (end === undefined || end <= start) continue;
    const styles = stylesAt(start);
    const revision = revisionAt(start) ?? "";
    const key = `${styles.join("+")}|${revision}`;
    if (run.text && run.key !== key) flush();
    run = { text: run.text + text.slice(start, end), key, styles, revision };
  }
  flush();
  // A paragraph whose text is all deleted still gets its (empty) <Text>.
  if (!hasText && deleted.length) return `<Text></Text>${body}`;
  return body || "<Text></Text>";
}

export function serializeFdx(
  paragraphs: ScreenplayParagraph[],
  titlePage?: ExportTitlePage,
  notes: FdxExportNote[] = [],
  revisions?: RevisionSets | null,
) {
  const notesByParagraph = new Map<string, FdxExportNote[]>();
  for (const note of notes) {
    if (!note.body.trim()) continue;
    notesByParagraph.set(note.paragraphId, [
      ...(notesByParagraph.get(note.paragraphId) ?? []),
      note,
    ]);
  }
  const serializeParagraph = (paragraph: ScreenplayParagraph, indent: string) =>
    `${indent}<Paragraph${layoutAttributes(paragraph)}${numberAttribute(paragraph)} Type="${escapeXml(exportedFdxType(paragraph))}" UUID="${escapeXml(paragraph.id)}">${serializeSceneProperties(paragraph)}${paragraphBody(paragraph, notesByParagraph.get(paragraph.id) ?? [])}</Paragraph>`;
  const body = dualDialogueLayout(paragraphs)
    .map((item) =>
      item.kind === "paragraph"
        ? serializeParagraph(item.paragraph, "    ")
        : [
            "    <Paragraph>",
            "      <DualDialogue>",
            ...[...item.left, ...item.right].map((paragraph) =>
              serializeParagraph(paragraph, "        "),
            ),
            "      </DualDialogue>",
            "    </Paragraph>",
          ].join("\n"),
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n<FinalDraft DocumentType="Script" Version="3">\n  <Content>\n${body}\n  </Content>\n${titlePage ? serializeTitlePage(titlePage.title, titlePage.lines, escapeXml) : ""}${serializeLockedPages(paragraphs)}${serializeRevisionSets(revisions)}</FinalDraft>\n`;
}

// Positions count the text as exported, so edits since import move each lock with its paragraph.
function serializeLockedPages(paragraphs: ScreenplayParagraph[]) {
  const texts = paragraphs.map(({ text }) => xmlSafeText(text));
  const starts = paragraphStarts(texts);
  const locks = paragraphs.flatMap(({ lockedPage }, index) =>
    lockedPage
      ? [
          {
            ...lockedPage,
            position: starts[index] + Math.min(lockedPage.offset, texts[index].length),
          },
        ]
      : [],
  );
  if (!locks.length) return "";
  const elements = locks.map(
    (lock, index) =>
      `    <LockedPage LevelIndex="${index}" LockLevel="${lock.level ?? 0}" PageNumber="${escapeXml(lock.page)}" Position="${lock.position}"/>`,
  );
  return `  <LockedPages>\n${elements.join("\n")}\n  </LockedPages>\n`;
}

export const blankParagraph = (): ScreenplayParagraph => ({
  id: id(),
  type: "scene-heading",
  text: "",
});
