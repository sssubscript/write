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

const selectedRoots = (range: Range, selector: string) => {
  const startRoot = closestFromNode(range.startContainer, selector);
  const endRoot = closestFromNode(range.endContainer, selector);
  if (!startRoot || !endRoot) return [];
  const roots = [...document.querySelectorAll<HTMLElement>(selector)];
  const startIndex = roots.indexOf(startRoot);
  const endIndex = roots.indexOf(endRoot);
  if (startIndex < 0 || endIndex < startIndex) return [];
  return roots.slice(startIndex, endIndex + 1);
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
  const roots = selectedRoots(range, selector);
  const lastIndex = roots.length - 1;
  return roots.flatMap((root, index) => {
    const paragraph = paragraphs.find((item) => item.id === root.dataset.paragraphId);
    if (!paragraph) return [];
    const start = index === 0 ? textOffsetIn(root, range.startContainer, range.startOffset) : 0;
    const end =
      index === lastIndex
        ? textOffsetIn(root, range.endContainer, range.endOffset)
        : paragraph.text.length;
    return start === end ? [] : [{ paragraph, start, end }];
  });
};

const paragraphIndexOf = (paragraphs: ScreenplayParagraph[], element: HTMLElement) =>
  paragraphs.findIndex((item) => item.id === element.dataset.paragraphId);

/** A selection that starts in one paragraph editor and ends in a later one. */
export const crossParagraphSelection = (paragraphs: ScreenplayParagraph[]) => {
  const range = expandedSelectionRange();
  if (!range) return null;
  const startEditor = closestFromNode(range.startContainer, paragraphEditorSelector);
  const endEditor = closestFromNode(range.endContainer, paragraphEditorSelector);
  if (!startEditor || !endEditor || startEditor === endEditor) return null;
  const startIndex = paragraphIndexOf(paragraphs, startEditor);
  const endIndex = paragraphIndexOf(paragraphs, endEditor);
  if (startIndex < 0 || endIndex <= startIndex) return null;
  return {
    startIndex,
    endIndex,
    startOffset: textOffsetIn(startEditor, range.startContainer, range.startOffset),
    endOffset: textOffsetIn(endEditor, range.endContainer, range.endOffset),
  };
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

const paragraphEditor = (paragraphId: string) =>
  document.querySelector<HTMLElement>(
    `.paragraph-editor[data-paragraph-id="${CSS.escape(paragraphId)}"]`,
  );

const selectOnly = (range: Range) => {
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
};

/** Focuses the editor and puts the caret at the start of a paragraph; false if not rendered. */
export const focusParagraphStart = (paragraphId: string) => {
  const input = paragraphEditor(paragraphId);
  if (!input) return false;
  input.closest<HTMLElement>(".screenplay-editable")?.focus();
  const range = document.createRange();
  range.selectNodeContents(input);
  range.collapse(true);
  selectOnly(range);
  return true;
};

const textPosition = (root: Node, offset: number) => {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let remaining = offset;
  let node = walker.nextNode();
  while (node && remaining > node.textContent!.length) {
    remaining -= node.textContent!.length;
    node = walker.nextNode();
  }
  return node ? { node, offset: remaining } : null;
};

/** Puts the caret at a text offset inside a paragraph; false if it cannot be placed yet. */
export const placeCaret = (paragraphId: string, offset: number) => {
  const input = paragraphEditor(paragraphId);
  const position = input ? textPosition(input, offset) : null;
  if (!position) return false;
  const range = document.createRange();
  range.setStart(position.node, position.offset);
  range.collapse(true);
  selectOnly(range);
  return true;
};

/** The paragraph id the document selection is anchored in, if it is inside the editor. */
export const selectedEditorParagraphId = () => {
  const paragraph = closestFromNode(
    window.getSelection()?.anchorNode,
    ".paragraph[data-paragraph-id]",
  );
  if (!paragraph?.closest(".screenplay-editable")) return undefined;
  return paragraph.dataset.paragraphId || null;
};
