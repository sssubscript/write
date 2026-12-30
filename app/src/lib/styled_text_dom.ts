import { textPosition } from "./caret_geometry";
import { textOffsetIn } from "./dom_selection_edges";
import { type StyledRun, styledSegments, type TextStyle } from "./fdx";

const styleAttribute = "data-text-style";

/** Inline CSS that shows `styles`; shared by the editor and the layers drawn behind it. */
export const textStyleCss = (styles: readonly TextStyle[]) => {
  const decorations = [
    styles.includes("underline") && "underline",
    styles.includes("strikeout") && "line-through",
  ].filter(Boolean);
  return {
    fontWeight: styles.includes("bold") ? "bold" : undefined,
    fontStyle: styles.includes("italic") ? "italic" : undefined,
    textDecorationLine: decorations.length ? decorations.join(" ") : undefined,
    textTransform: styles.includes("allcaps") ? ("uppercase" as const) : undefined,
  };
};

const styledSpan = (text: string, styles: readonly TextStyle[]) => {
  const span = document.createElement("span");
  span.setAttribute(styleAttribute, styles.join(" "));
  Object.assign(span.style, textStyleCss(styles));
  span.textContent = text;
  return span;
};

// The editor's text parts as rendered: a text node is plain, a style span is styled. Anything
// else, such as a span the browser made while typing, makes the rendering stale.
const renderedSegments = (editor: HTMLElement) => {
  const segments: { text: string; styles: string }[] = [];
  for (const node of editor.childNodes) {
    if (node instanceof HTMLBRElement && node.hasAttribute("data-line-break-placeholder")) continue;
    if (node.nodeType === Node.TEXT_NODE) segments.push({ text: node.nodeValue || "", styles: "" });
    else if (
      node instanceof HTMLSpanElement &&
      node.hasAttribute(styleAttribute) &&
      node.childNodes.length === 1 &&
      node.firstChild?.nodeType === Node.TEXT_NODE
    )
      segments.push({ text: node.textContent || "", styles: node.getAttribute(styleAttribute)! });
    else return null;
  }
  return segments;
};

const matches = (editor: HTMLElement, wanted: ReturnType<typeof styledSegments>) => {
  const rendered = renderedSegments(editor)?.filter((segment) => segment.text);
  const parts = wanted.filter((segment) => segment.text);
  return (
    rendered?.length === parts.length &&
    rendered.every(
      (segment, index) =>
        segment.text === parts[index].text && segment.styles === parts[index].styles.join(" "),
    )
  );
};

// The selection's anchor and focus as text offsets in `editor`, when both lie inside it.
const selectionIn = (editor: HTMLElement) => {
  const selection = window.getSelection();
  const { anchorNode, focusNode } = selection ?? {};
  if (!selection || !anchorNode || !focusNode) return null;
  if (!editor.contains(anchorNode) || !editor.contains(focusNode)) return null;
  return {
    anchor: textOffsetIn(editor, anchorNode, selection.anchorOffset),
    focus: textOffsetIn(editor, focusNode, selection.focusOffset),
  };
};

const restoreSelection = (editor: HTMLElement, offsets: { anchor: number; focus: number }) => {
  const anchor = textPosition(editor, offsets.anchor);
  const focus = textPosition(editor, offsets.focus);
  if (anchor && focus)
    window.getSelection()?.setBaseAndExtent(anchor.node, anchor.offset, focus.node, focus.offset);
};

/**
 * Shows a paragraph editor's styled ranges by wrapping them in style spans. React renders the
 * editor's text as one string, which it rewrites whenever the text changes, so the spans are kept
 * outside React and rebuilt after each render when they no longer match `text` and `runs`. A
 * paragraph without styles is left as React rendered it, unless it still holds old style spans.
 * The selection keeps its text offsets across a rebuild.
 */
export const syncStyledText = (
  editor: HTMLElement,
  text: string,
  runs: readonly StyledRun[] | undefined,
) => {
  const wanted = styledSegments(text, runs);
  const styled = wanted.some((segment) => segment.styles.length);
  if (!styled && !editor.querySelector(`[${styleAttribute}]`)) return;
  if (matches(editor, wanted)) return;
  const selection = selectionIn(editor);
  editor.replaceChildren(
    ...wanted
      .filter((segment) => segment.text)
      .map((segment) =>
        segment.styles.length
          ? styledSpan(segment.text, segment.styles)
          : document.createTextNode(segment.text),
      ),
  );
  if (selection) restoreSelection(editor, selection);
};
