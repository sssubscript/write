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
