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

/** A paragraph's horizontal alignment when it overrides its element's default (#460). */
export type ParagraphAlignment = "left" | "center" | "right" | "full";

export const paragraphAlignments: readonly ParagraphAlignment[] = [
  "left",
  "center",
  "right",
  "full",
];

export type ScreenplayParagraph = {
  id: string;
  type: ParagraphType;
  text: string;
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
  /** A scene heading's title, from Final Draft's Scene Properties (#461). */
  sceneTitle?: string;
  /** A scene heading's summary, one line per summary paragraph (#461). */
  sceneSummary?: string;
};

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

/** A parsed Final Draft file: its paragraphs, plus the title and the rest of its title page. */
export type FdxDocument = {
  paragraphs: ScreenplayParagraph[];
  /** The title the title page names, or null when it has none. */
  title: string | null;
  /** The title page text after the title. */
  titlePage: TitlePageLine[];
};

export function parseFdx(xml: string): ScreenplayParagraph[] {
  return parseFdxDocument(xml).paragraphs;
}

export function parseFdxDocument(xml: string): FdxDocument {
  const document = new DOMParser().parseFromString(xml, "application/xml");
  if (
    document.querySelector("parsererror") ||
    document.documentElement.localName !== "FinalDraft"
  ) {
    throw new Error("This file is not a valid Final Draft document.");
  }

  const { title, lines } = readTitlePage(document.documentElement);
  const content = Array.from(document.documentElement.children).find(
    (child) => child.localName.toLowerCase() === "content",
  );
  return { paragraphs: content ? readParagraphs(content) : [], title, titlePage: lines };
}

function readParagraphs(content: Element): ScreenplayParagraph[] {
  // File UUIDs are ignored: hand-edited or merged files often repeat them, and
  // duplicate ids make edits land in the wrong paragraph.
  return Array.from(content.children)
    .flatMap(contentParagraphs)
    .map((element) => {
      const paragraph: ScreenplayParagraph = {
        id: id(),
        ...importedType(element.getAttribute("Type")),
        text: paragraphText(element),
        ...paragraphLayout(element),
      };
      return paragraph.type === "scene-heading"
        ? { ...paragraph, ...sceneProperties(element) }
        : paragraph;
    })
    .filter((paragraph) => paragraph.text.trim() || paragraph.type !== "action");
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

/** The title page an export writes: the script's title, then the rest kept from an import. */
export type ExportTitlePage = { title: string; lines: TitlePageLine[] };

export function serializeFdx(paragraphs: ScreenplayParagraph[], titlePage?: ExportTitlePage) {
  const body = paragraphs
    .map(
      (paragraph) =>
        `    <Paragraph${layoutAttributes(paragraph)}${numberAttribute(paragraph)} Type="${escapeXml(exportedFdxType(paragraph))}" UUID="${escapeXml(paragraph.id)}">${serializeSceneProperties(paragraph)}<Text>${escapeXml(paragraph.text)}</Text></Paragraph>`,
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n<FinalDraft DocumentType="Script" Version="3">\n  <Content>\n${body}\n  </Content>\n${titlePage ? serializeTitlePage(titlePage.title, titlePage.lines, escapeXml) : ""}</FinalDraft>\n`;
}

export const blankParagraph = (): ScreenplayParagraph => ({
  id: id(),
  type: "scene-heading",
  text: "",
});
