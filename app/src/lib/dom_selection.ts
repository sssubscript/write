import {
  closestFromNode,
  selectedRoots,
  selectionEdges,
  textOffsetIn,
} from "./dom_selection_edges";
import type { ScreenplayParagraph } from "./fdx";

export { closestFromNode, textOffsetIn } from "./dom_selection_edges";

export type ParagraphRange = {
  paragraph: ScreenplayParagraph;
  start: number;
  end: number;
};

export const paragraphEditorSelector = ".paragraph-editor[data-paragraph-id]";
export const annotationSelectableSelector = ".annotation-selectable[data-paragraph-id]";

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
