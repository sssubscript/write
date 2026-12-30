export type ParagraphType =
  | "scene-heading"
  | "action"
  | "character"
  | "parenthetical"
  | "dialogue"
  | "transition"
  | "shot"
  | "general";

/** Text from `start` up to `end` (character offsets) that belongs to Final Draft revision set `revision`. */
export type RevisionRun = { start: number; end: number; revision: string };

/**
 * Text Final Draft keeps as removed in revision set `revision` (`<DeletedText>`), shown struck
 * through at character offset `at` of the paragraph's text. It is not part of the text itself.
 */
export type DeletedRun = { at: number; text: string; revision: string };

export type ScreenplayParagraph = {
  id: string;
  type: ParagraphType;
  text: string;
  /** Revised runs, in order and not overlapping; absent when no text is revised. */
  revisions?: RevisionRun[];
  /** Deleted revision text, in order of position; absent when there is none. */
  deletions?: DeletedRun[];
  /** A scene heading's title, from Final Draft's Scene Properties (#461). */
  sceneTitle?: string;
  /** A scene heading's summary, one line per summary paragraph (#461). */
  sceneSummary?: string;
};

/** A Final Draft production revision set, such as "Blue Rev." marked `*`. */
export type RevisionSet = { id: string; name: string; mark: string; color: string; style: string };

/** A script's revision sets and the one new edits belong to in Final Draft. */
export type RevisionSets = { activeSet: string | null; sets: RevisionSet[] };

export type FdxDocument = { paragraphs: ScreenplayParagraph[]; revisions: RevisionSets | null };

export const paragraphTypes: { value: ParagraphType; label: string }[] = [
  { value: "scene-heading", label: "Scene heading" },
  { value: "action", label: "Action" },
  { value: "character", label: "Character" },
  { value: "dialogue", label: "Dialogue" },
  { value: "parenthetical", label: "Parenthetical" },
  { value: "transition", label: "Transition" },
  { value: "shot", label: "Shot" },
  { value: "general", label: "General" },
];

const typeOrder = paragraphTypes.map(({ value }) => value);

export const nextParagraphType = (type: ParagraphType): ParagraphType => {
  switch (type) {
    case "scene-heading":
    case "transition":
    case "shot":
      return "action";
    case "character":
    case "parenthetical":
      return "dialogue";
    case "dialogue":
    case "general":
    case "action":
      return "action";
  }
};

/** The element type after `type` (Tab), or before it when `step` is -1 (Shift+Tab). */
export const cycleParagraphType = (type: ParagraphType, step: 1 | -1 = 1): ParagraphType => {
  const index = typeOrder.indexOf(type);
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
};

const id = () => crypto.randomUUID();

const childrenNamed = (element: Element, name: string) =>
  Array.from(element.children).filter((child) => child.localName.toLowerCase() === name);

// Final Draft writes dual dialogue either directly under <Content> or wrapped in an
// untyped <Paragraph>; in both cases the speeches are the inner paragraphs, in order.
function contentParagraphs(element: Element): Element[] {
  const name = element.localName.toLowerCase();
  if (name === "dualdialogue") return childrenNamed(element, "paragraph");
  if (name !== "paragraph") return [];
  const dual = childrenNamed(element, "dualdialogue");
  if (dual.length === 0) return [element];
  return dual.flatMap((block) => childrenNamed(block, "paragraph"));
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

export function parseFdx(xml: string): ScreenplayParagraph[] {
  return parseFdxDocument(xml).paragraphs;
}

/** A Final Draft file's paragraphs and its revision sets. */
export function parseFdxDocument(xml: string): FdxDocument {
  const document = new DOMParser().parseFromString(xml, "application/xml");
  if (
    document.querySelector("parsererror") ||
    document.documentElement.localName !== "FinalDraft"
  ) {
    throw new Error("This file is not a valid Final Draft document.");
  }

  const root = document.documentElement;
  const content = childrenNamed(root, "content")[0];
  const revisions = parseRevisionSets(childrenNamed(root, "revisions")[0]);
  if (!content) return { paragraphs: [], revisions };

  // File UUIDs are ignored: hand-edited or merged files often repeat them, and
  // duplicate ids make edits land in the wrong paragraph.
  const paragraphs = Array.from(content.children)
    .flatMap(contentParagraphs)
    .map((element) => {
      const paragraph = parseParagraph(element);
      return paragraph.type === "scene-heading"
        ? { ...paragraph, ...sceneProperties(element) }
        : paragraph;
    })
    .filter((paragraph) => paragraph.text.trim() || paragraph.type !== "action");
  return { paragraphs, revisions };
}

function parseParagraph(element: Element): ScreenplayParagraph {
  const type = typeMap[(element.getAttribute("Type") || "Action").trim().toLowerCase()] || "action";
  const runs: { text: string; revision: string }[] = [];
  const deletions: DeletedRun[] = [];
  let offset = 0;
  for (const child of Array.from(element.children)) {
    const name = child.localName.toLowerCase();
    if (name !== "text" && name !== "deletedtext") continue;
    const run = {
      text: child.textContent || "",
      revision: child.getAttribute("RevisionID")?.trim() || "",
    };
    if (name === "text") {
      runs.push(run);
      offset += run.text.length;
    } else if (run.text) deletions.push({ at: offset, ...run });
  }
  const text = runs.map((run) => run.text).join("");
  const paragraph: ScreenplayParagraph = { id: id(), type, text: text || directText(element) };
  const revisions = text ? revisionRuns(runs) : [];
  if (revisions.length) paragraph.revisions = revisions;
  if (deletions.length)
    paragraph.deletions = text ? deletions : deletions.map((run) => ({ ...run, at: 0 }));
  return paragraph;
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

/** The title and summary in a scene heading's <SceneProperties>, leaving out empty ones. */
function sceneProperties(
  heading: Element,
): Pick<ScreenplayParagraph, "sceneTitle" | "sceneSummary"> {
  const [properties] = childrenNamed(heading, "sceneproperties");
  if (!properties) return {};
  const title = properties.getAttribute("Title")?.trim();
  const summary = childrenNamed(properties, "summary")
    .flatMap((block) => childrenNamed(block, "paragraph"))
    .map(paragraphText)
    .join("\n")
    .trim();
  return { ...(title && { sceneTitle: title }), ...(summary && { sceneSummary: summary }) };
}

// Paragraphs nest Final Draft metadata (scene summaries, arc beats, script
// notes) in child elements, so a paragraph without <Text> falls back to its
// own text nodes only. Whitespace between elements is formatting, not text.
function directText(element: Element) {
  const text = Array.from(element.childNodes)
    .filter((node) => node.nodeType === 3 || node.nodeType === 4)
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

const revisionAttribute = (revision: string) =>
  revision ? ` RevisionID="${escapeXml(revision)}"` : "";

// The paragraph's text as <Text> runs, each revised run carrying its set's RevisionID, with its
// deleted revision text as <DeletedText> runs at their offsets.
function textRuns({ text, revisions = [], deletions = [] }: ScreenplayParagraph) {
  const segments: { from: number; to: number; revision: string }[] = [];
  let offset = 0;
  const plain = (end: number) => {
    if (end > offset) segments.push({ from: offset, to: end, revision: "" });
  };
  for (const { start, end, revision } of revisions) {
    const from = Math.max(start, offset);
    const to = Math.min(end, text.length);
    if (!revision || to <= from) continue;
    plain(from);
    segments.push({ from, to, revision });
    offset = to;
  }
  plain(text.length);

  const pending = deletions
    .filter((run) => run.text)
    .map((run) => ({ ...run, at: Math.min(Math.max(0, run.at), text.length) }))
    .sort((a, b) => a.at - b.at);
  const runs: string[] = [];
  const deletedUpTo = (at: number) => {
    while (pending.length && pending[0].at <= at) {
      const { text: deleted, revision } = pending.shift() as DeletedRun;
      runs.push(`<DeletedText${revisionAttribute(revision)}>${escapeXml(deleted)}</DeletedText>`);
    }
  };
  for (const { from, to, revision } of segments) {
    let at = from;
    while (at < to) {
      deletedUpTo(at);
      const next = pending.length && pending[0].at < to ? pending[0].at : to;
      runs.push(`<Text${revisionAttribute(revision)}>${escapeXml(text.slice(at, next))}</Text>`);
      at = next;
    }
  }
  deletedUpTo(text.length);
  return text ? runs.join("") : `<Text></Text>${runs.join("")}`;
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

export function serializeFdx(paragraphs: ScreenplayParagraph[], revisions?: RevisionSets | null) {
  const body = paragraphs
    .map(
      (paragraph) =>
        `    <Paragraph Type="${finalDraftType[paragraph.type]}" UUID="${escapeXml(paragraph.id)}">${serializeSceneProperties(paragraph)}${textRuns(paragraph)}</Paragraph>`,
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n<FinalDraft DocumentType="Script" Version="3">\n  <Content>\n${body}\n  </Content>\n${serializeRevisionSets(revisions)}</FinalDraft>\n`;
}

export const blankParagraph = (): ScreenplayParagraph => ({
  id: id(),
  type: "scene-heading",
  text: "",
});
