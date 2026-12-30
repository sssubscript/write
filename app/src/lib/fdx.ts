export type ParagraphType =
  | "scene-heading"
  | "action"
  | "character"
  | "parenthetical"
  | "dialogue"
  | "transition"
  | "shot"
  | "general";

export type ScreenplayParagraph = {
  id: string;
  type: ParagraphType;
  text: string;
};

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

export function parseFdx(xml: string): ScreenplayParagraph[] {
  const document = new DOMParser().parseFromString(xml, "application/xml");
  if (
    document.querySelector("parsererror") ||
    document.documentElement.localName !== "FinalDraft"
  ) {
    throw new Error("This file is not a valid Final Draft document.");
  }

  const content = Array.from(document.documentElement.children).find(
    (child) => child.localName.toLowerCase() === "content",
  );
  if (!content) return [];

  // File UUIDs are ignored: hand-edited or merged files often repeat them, and
  // duplicate ids make edits land in the wrong paragraph.
  return Array.from(content.children)
    .flatMap(contentParagraphs)
    .map((element) => ({
      id: id(),
      type: typeMap[(element.getAttribute("Type") || "Action").trim().toLowerCase()] || "action",
      text:
        Array.from(element.children)
          .filter((child) => child.localName.toLowerCase() === "text")
          .map((child) => child.textContent || "")
          .join("") || directText(element),
    }))
    .filter((paragraph) => paragraph.text.trim() || paragraph.type !== "action");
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
 * rest are dropped, since they show as nothing in the editor.
 */
export const xmlSafeText = (text: string) =>
  text.replace(/[\u000B\u000C]/g, "\n").replace(xmlForbidden, "");

const escapeXml = (value: string) =>
  xmlSafeText(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");

export function serializeFdx(paragraphs: ScreenplayParagraph[]) {
  const body = paragraphs
    .map(
      (paragraph) =>
        `    <Paragraph Type="${finalDraftType[paragraph.type]}" UUID="${escapeXml(paragraph.id)}"><Text>${escapeXml(paragraph.text)}</Text></Paragraph>`,
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n<FinalDraft DocumentType="Script" Version="3">\n  <Content>\n${body}\n  </Content>\n</FinalDraft>\n`;
}

export const blankParagraph = (): ScreenplayParagraph => ({
  id: id(),
  type: "scene-heading",
  text: "",
});
