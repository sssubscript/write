import type { ScreenplayParagraph } from "./fdx";

export type ParagraphRange = {
  paragraph: ScreenplayParagraph;
  start: number;
  end: number;
};

export const paragraphEditorSelector = ".paragraph-editor[data-paragraph-id]";
export const annotationSelectableSelector = ".annotation-selectable[data-paragraph-id]";

const elementOf = (node: Node | null | undefined) =>
  node?.nodeType === Node.ELEMENT_NODE ? (node as Element) : node?.parentElement;

export const closestFromNode = (node: Node | null | undefined, selector: string) =>
  elementOf(node)?.closest<HTMLElement>(selector);

/** The selection's first range, or null when nothing is selected. */
export const firstSelectionRange = () => {
  const selection = window.getSelection();
  return selection?.rangeCount ? selection.getRangeAt(0) : null;
};

/** The selection's first range when it spans at least one character. */
export const expandedSelectionRange = () => {
  const range = firstSelectionRange();
  return range && !range.collapsed ? range : null;
};

/** Number of characters of `root`'s text that come before `offset` within `node`. */
export const textOffsetIn = (root: Node, node: Node, offset: number) => {
  const before = document.createRange();
  before.selectNodeContents(root);
  before.setEnd(node, offset);
  return before.toString().length;
};

type SelectionEdge = {
  /** The paragraph element the edge falls in, or the first or last one the range covers. */
  root: HTMLElement;
  /** The edge's text offset within `root`. */
  offset: number;
  /** Whether the edge itself lies inside `root`, rather than on a wrapper around it. */
  inside: boolean;
};

const textLengthOf = (root: HTMLElement) => textOffsetIn(root, root, root.childNodes.length);

// Where one edge of `range` falls among the paragraphs matching `selector`. Select All leaves
// an edge on a paragraph's wrapper or the editable root rather than in its text, so such an
// edge resolves to the first (start) or last (end) paragraph the range covers.
const selectionEdge = (
  range: Range,
  selector: string,
  edge: "start" | "end",
): SelectionEdge | null => {
  const container = edge === "start" ? range.startContainer : range.endContainer;
  const offset = edge === "start" ? range.startOffset : range.endOffset;
  const inside = closestFromNode(container, selector);
  if (inside)
    return { root: inside, offset: textOffsetIn(inside, container, offset), inside: true };
  const covered = [...document.querySelectorAll<HTMLElement>(selector)].filter((root) =>
    range.intersectsNode(root),
  );
  const root = edge === "start" ? covered[0] : covered.at(-1);
  if (!root) return null;
  return { root, offset: edge === "start" ? 0 : textLengthOf(root), inside: false };
};

const selectionEdges = (range: Range, selector: string) => {
  const start = selectionEdge(range, selector, "start");
  const end = selectionEdge(range, selector, "end");
  return start && end ? { start, end } : null;
};

const selectedRoots = (range: Range, selector: string) => {
  const edges = selectionEdges(range, selector);
  if (!edges) return null;
  const roots = [...document.querySelectorAll<HTMLElement>(selector)];
  const startIndex = roots.indexOf(edges.start.root);
  const endIndex = roots.indexOf(edges.end.root);
  if (startIndex < 0 || endIndex < startIndex) return null;
  return { ...edges, roots: roots.slice(startIndex, endIndex + 1) };
};

/**
 * The non-empty parts of each paragraph the current selection covers, where paragraphs are
 * rendered as elements matching `selector` with a `data-paragraph-id`.
 */
export const selectedParagraphRanges = (
  selector: string,
  paragraphs: ScreenplayParagraph[],
): ParagraphRange[] => {
  const range = expandedSelectionRange();
  if (!range) return [];
  const selected = selectedRoots(range, selector);
  if (!selected) return [];
  const lastIndex = selected.roots.length - 1;
  return selected.roots.flatMap((root, index) => {
    const paragraph = paragraphs.find((item) => item.id === root.dataset.paragraphId);
    if (!paragraph) return [];
    const start = index === 0 ? selected.start.offset : 0;
    const end = index === lastIndex ? selected.end.offset : paragraph.text.length;
    return start === end ? [] : [{ paragraph, start, end }];
  });
};

const paragraphIndexOf = (paragraphs: ScreenplayParagraph[], element: HTMLElement) =>
  paragraphs.findIndex((item) => item.id === element.dataset.paragraphId);

/**
 * A selection the browser cannot edit on its own: one that starts in one paragraph editor and
 * ends in a later one, or that has an edge outside any paragraph editor, as after Select All.
 */
export const crossParagraphSelection = (paragraphs: ScreenplayParagraph[]) => {
  const range = expandedSelectionRange();
  if (!range) return null;
  const edges = selectionEdges(range, paragraphEditorSelector);
  if (!edges) return null;
  const { start, end } = edges;
  if (start.inside && end.inside && start.root === end.root) return null;
  const startIndex = paragraphIndexOf(paragraphs, start.root);
  const endIndex = paragraphIndexOf(paragraphs, end.root);
  if (startIndex < 0 || endIndex < startIndex) return null;
  return { startIndex, endIndex, startOffset: start.offset, endOffset: end.offset };
};

/** The selection's start and end offsets inside `target`, or 0/0 when it lies elsewhere. */
export const selectionOffsetsWithin = (target: HTMLElement) => {
  const range = firstSelectionRange();
  if (!range || !target.contains(range.startContainer) || !target.contains(range.endContainer))
    return { start: 0, end: 0 };
  return {
    start: textOffsetIn(target, range.startContainer, range.startOffset),
    end: textOffsetIn(target, range.endContainer, range.endOffset),
  };
};

/** The caret offset at the selection's end inside `target`, or null when it lies elsewhere. */
export const selectionEndOffsetWithin = (target: HTMLElement) => {
  const range = firstSelectionRange();
  if (!range || !target.contains(range.endContainer)) return null;
  return textOffsetIn(target, range.endContainer, range.endOffset);
};

/** The paragraph editor an event happened in, falling back to the selection's anchor. */
export const editedParagraphElement = (target: EventTarget) =>
  (target as HTMLElement).closest<HTMLElement>(paragraphEditorSelector) ||
  closestFromNode(window.getSelection()?.anchorNode, paragraphEditorSelector);
