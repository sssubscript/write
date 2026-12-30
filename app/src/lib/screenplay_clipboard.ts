import {
  normalizeStyledRuns,
  type ParagraphType,
  paragraphTypes,
  type StyledRun,
  styledSegments,
  type TextStyle,
  textStyles,
  xmlSafeText,
} from "./fdx";

/** A copied paragraph; `styles` are its styled ranges, when some of its text is styled. */
export type ClipboardParagraph = { type: ParagraphType; text: string; styles?: StyledRun[] };

const indentation: Partial<Record<ParagraphType, string>> = {
  character: "                    ",
  dialogue: "          ",
  parenthetical: "               ",
  lyrics: "          ",
};

/** Element types the page shows in upper case, whatever case the writer typed. */
const upperCaseTypes: ReadonlySet<ParagraphType> = new Set([
  "scene-heading",
  "character",
  "transition",
  "new-act",
  "end-of-act",
]);

/** Columns on a typed screenplay page; Transitions end at its right edge. */
const pageColumns = 60;

/** A paragraph's text as the page shows it. */
const displayedText = (paragraph: ClipboardParagraph) =>
  upperCaseTypes.has(paragraph.type) ? paragraph.text.toUpperCase() : paragraph.text;

const rightAligned = (text: string) =>
  text
    .split("\n")
    .map((line) => line.padStart(pageColumns))
    .join("\n");

const centered = (text: string) =>
  text
    .split("\n")
    .map((line) => line.padStart(Math.floor((pageColumns + line.length) / 2)))
    .join("\n");

/** Every line of a paragraph starts at its element's indent, not only the first. */
const indented = (text: string, indent: string) =>
  text
    .split("\n")
    .map((line) => `${indent}${line}`)
    .join("\n");

export const formatScreenplayClipboardText = (paragraphs: ClipboardParagraph[]) =>
  paragraphs
    .map((paragraph) => {
      const text = displayedText(paragraph);
      if (paragraph.type === "transition") return rightAligned(text);
      if (paragraph.type === "new-act" || paragraph.type === "end-of-act") return centered(text);
      return indented(text, indentation[paragraph.type] || "");
    })
    .join("\n\n");

const htmlStyles: Partial<Record<ParagraphType, string>> = {
  character: "margin-left:205px;text-transform:uppercase",
  dialogue: "margin-left:100px",
  parenthetical: "margin-left:150px",
  transition: "text-align:right;text-transform:uppercase",
  "scene-heading": "text-transform:uppercase;margin-top:28px",
  "new-act": "text-align:center;text-transform:uppercase;text-decoration:underline",
  "end-of-act": "text-align:center;text-transform:uppercase;text-decoration:underline",
  lyrics: "margin-left:100px;font-style:italic",
};

const escapeHtml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

// Inline CSS for a styled run, so other apps that paste HTML show its emphasis too.
const styledRunCss = (styles: readonly TextStyle[]) => {
  const decorations = [
    styles.includes("underline") && "underline",
    styles.includes("strikeout") && "line-through",
  ].filter(Boolean);
  return [
    styles.includes("bold") && "font-weight:bold",
    styles.includes("italic") && "font-style:italic",
    styles.includes("allcaps") && "text-transform:uppercase",
    decorations.length && `text-decoration:${decorations.join(" ")}`,
  ]
    .filter(Boolean)
    .join(";");
};

// The visible text, with styled ranges in spans that show their styles in other apps.
const visibleHtml = (paragraph: ClipboardParagraph) =>
  styledSegments(displayedText(paragraph), paragraph.styles)
    .map(({ text, styles }) =>
      styles.length
        ? `<span style="${styledRunCss(styles)}">${escapeHtml(text)}</span>`
        : escapeHtml(text),
    )
    .join("");

const stylesAttribute = (paragraph: ClipboardParagraph) => {
  const styles = normalizeStyledRuns(paragraph.styles, paragraph.text.length);
  return styles ? ` data-screenplay-styles="${escapeHtml(JSON.stringify(styles))}"` : "";
};

/**
 * The visible text is upper-cased where the page shows it so, since many paste targets drop
 * `text-transform`; `data-screenplay-text` keeps the typed text so pasting into Write keeps it,
 * and `data-screenplay-styles` its styled ranges.
 */

export const formatScreenplayClipboardHtml = (paragraphs: ClipboardParagraph[]) =>
  paragraphs
    .map(
      (paragraph) =>
        `<div data-screenplay-type="${paragraph.type}" data-screenplay-text="${escapeHtml(paragraph.text)}"${stylesAttribute(paragraph)} style="font:16px/1.25 'Courier New',monospace;white-space:pre-wrap;margin-bottom:16px;${htmlStyles[paragraph.type] || ""}">${visibleHtml(paragraph)}</div>`,
    )
    .join("");

/**
 * A pasted paragraph. `type` and `styles` are only known when the clipboard came from Write
 * itself; `styles` is then left out when the copied text was plain.
 */
export type PastedParagraph = { type?: ParagraphType; text: string; styles?: StyledRun[] };

const isParagraphType = (value: string | null): value is ParagraphType =>
  paragraphTypes.some((type) => type.value === value);

const isStyledRun = (value: unknown): value is StyledRun => {
  const run = value as Partial<StyledRun> | null;
  return (
    typeof run?.start === "number" &&
    typeof run.end === "number" &&
    Array.isArray(run.styles) &&
    run.styles.every((style) => textStyles.includes(style))
  );
};

// The styled ranges in a `data-screenplay-styles` attribute; ones that are not well formed are
// dropped, so a hand-made clipboard cannot style text it does not cover.
const parseStyles = (value: string | null, text: string) => {
  if (!value) return undefined;
  try {
    const parsed: unknown = JSON.parse(value);
    return normalizeStyledRuns(
      Array.isArray(parsed) ? parsed.filter(isStyledRun) : [],
      text.length,
    );
  } catch {
    return undefined;
  }
};

/** The typed paragraphs in HTML copied from Write, or an empty list for any other HTML. */
export const parseScreenplayClipboardHtml = (html: string): ClipboardParagraph[] =>
  [...new DOMParser().parseFromString(html, "text/html").querySelectorAll("[data-screenplay-type]")]
    .map((element) => {
      const text = element.getAttribute("data-screenplay-text") ?? element.textContent ?? "";
      const styles = parseStyles(element.getAttribute("data-screenplay-styles"), text);
      return {
        type: element.getAttribute("data-screenplay-type"),
        text,
        ...(styles && { styles }),
      };
    })
    .filter((paragraph): paragraph is ClipboardParagraph => isParagraphType(paragraph.type));

/**
 * What a paste should insert: Write's own paragraphs with their types when the HTML carries
 * them, otherwise the plain text as a single run that keeps its line breaks. Either way, the
 * characters an FDX file cannot hold are cleaned out.
 */
export const pastedParagraphs = (clipboard: { html: string; text: string }): PastedParagraph[] => {
  const typed = clipboard.html ? parseScreenplayClipboardHtml(clipboard.html) : [];
  // Control characters show as nothing in the editor and would break the FDX export (#438).
  if (typed.length)
    return typed.map((paragraph) => ({ ...paragraph, text: xmlSafeText(paragraph.text) }));
  const text = xmlSafeText(clipboard.text);
  return text ? [{ text }] : [];
};
