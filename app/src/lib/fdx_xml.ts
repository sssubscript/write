/** Shared XML reading and writing helpers for the Final Draft modules. */

export const childrenNamed = (element: Element, name: string) =>
  Array.from(element.children).filter((child) => child.localName.toLowerCase() === name);

export const isTextNode = (node: Node) => node.nodeType === 3 || node.nodeType === 4;

export const isNamed = (node: Node, name: string) =>
  node.nodeType === 1 && (node as Element).localName.toLowerCase() === name;

// Paragraphs nest Final Draft metadata (scene summaries, arc beats, script
// notes) in child elements, so a paragraph without <Text> falls back to its
// own text nodes only. Whitespace between elements is formatting, not text.
export function directText(element: Element) {
  const text = Array.from(element.childNodes)
    .filter(isTextNode)
    .map((node) => node.nodeValue || "")
    .join("");
  return text.trim() ? text : "";
}

/** A paragraph element's text, joined from its <Text> runs or else its own text nodes. */
export const paragraphText = (element: Element) =>
  childrenNamed(element, "text")
    .map((child) => child.textContent || "")
    .join("") || directText(element);

// Characters outside the XML 1.0 Char production: C0 controls other than tab, newline and
// carriage return, U+FFFE, U+FFFF, and lone surrogates. No character reference can hold them.
const xmlForbidden =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/**
 * `text` without the characters an XML file cannot hold (#438). Vertical tab, Word's manual
 * line break, and form feed, the page break of extracted PDF text, become line breaks; the
 * rest are dropped, since they show as nothing in the editor. Carriage returns become line
 * breaks too: XML parsers read a raw `\r\n` or `\r` back as `\n` (#450), so keeping them would
 * make an exported file import with different text.
 */
export const xmlSafeText = (text: string) =>
  text.replace(/\r\n?|[\u000B\u000C]/g, "\n").replace(xmlForbidden, "");

export const escapeXml = (value: string) =>
  xmlSafeText(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");

/** `<Paragraph><Text>…</Text></Paragraph>` for each line of `text`. */
export const textParagraphs = (text: string) =>
  text
    .split("\n")
    .map((line) => `<Paragraph><Text>${escapeXml(line)}</Text></Paragraph>`)
    .join("");
