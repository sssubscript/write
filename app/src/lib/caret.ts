import { closestFromNode } from "./dom_selection";

const paragraphEditor = (paragraphId: string) =>
  document.querySelector<HTMLElement>(
    `.paragraph-editor[data-paragraph-id="${CSS.escape(paragraphId)}"]`,
  );

const selectOnly = (range: Range) => {
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
};

const paragraphBoundary = (input: HTMLElement, atEnd: boolean) => {
  const range = document.createRange();
  const lastChild = input.lastChild;
  if (atEnd && lastChild?.nodeType === Node.TEXT_NODE) {
    range.setStart(lastChild, lastChild.textContent!.length);
  } else {
    range.selectNodeContents(input);
  }
  range.collapse(!atEnd);
  return range;
};

/**
 * Focuses the editor and puts the caret at the start (or, with `atEnd`, the end) of a paragraph;
 * false if the paragraph is not rendered yet.
 */
export const focusParagraphEditor = (paragraphId: string, atEnd: boolean) => {
  const input = paragraphEditor(paragraphId);
  if (!input) return false;
  input.closest<HTMLElement>(".screenplay-editable")?.focus();
  selectOnly(paragraphBoundary(input, atEnd));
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
