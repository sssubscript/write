import { textPosition } from "./caret_geometry";
import { closestFromNode, firstSelectionRange, textOffsetIn } from "./dom_selection";

/** The contentEditable editor element of a paragraph in Write mode, if rendered. */
export const paragraphEditor = (paragraphId: string) =>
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
 * false if the paragraph is not rendered yet. `preventScroll` leaves scrolling to the caller.
 */
export const focusParagraphEditor = (
  paragraphId: string,
  atEnd: boolean,
  preventScroll = false,
) => {
  const input = paragraphEditor(paragraphId);
  if (!input) return false;
  input.closest<HTMLElement>(".screenplay-editable")?.focus({ preventScroll });
  selectOnly(paragraphBoundary(input, atEnd));
  return true;
};

/**
 * Selects the text between two offsets inside a paragraph, or puts the caret at `start` when
 * `end` is omitted; false if it cannot be placed yet.
 */
export const placeCaret = (paragraphId: string, start: number, end = start) => {
  const input = paragraphEditor(paragraphId);
  const from = input ? textPosition(input, start) : null;
  const to = input && end !== start ? textPosition(input, end) : from;
  if (!from || !to) return false;
  const range = document.createRange();
  range.setStart(from.node, from.offset);
  range.setEnd(to.node, to.offset);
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

/**
 * Where the selection starts in a Write-mode paragraph editor, as a paragraph id and text offset;
 * null when it is not in one.
 */
export const selectedEditorCaret = () => {
  const range = firstSelectionRange();
  const editor = closestFromNode(range?.startContainer, ".paragraph-editor[data-paragraph-id]");
  if (!range || !editor?.closest(".screenplay-editable")) return null;
  return {
    paragraphId: editor.dataset.paragraphId!,
    offset: textOffsetIn(editor, range.startContainer, range.startOffset),
  };
};

const editorsIn = (root: HTMLElement) => [
  ...root.querySelectorAll<HTMLElement>(".paragraph-editor[data-paragraph-id]"),
];

// The paragraph editor in `root` holding the selection's focus, when the focus sits at its end
// (`forward`) or start; null otherwise.
const editorWithFocusAtEdge = (selection: Selection, root: HTMLElement, forward: boolean) => {
  const focusNode = selection.focusNode;
  const editor = closestFromNode(focusNode, ".paragraph-editor[data-paragraph-id]");
  if (!focusNode || !editor || !root.contains(editor)) return null;
  const offset = textOffsetIn(editor, focusNode, selection.focusOffset);
  return offset === (forward ? editor.textContent!.length : 0) ? editor : null;
};

const neighbouringEditor = (root: HTMLElement, editor: HTMLElement, forward: boolean) => {
  const editors = editorsIn(root);
  return editors[editors.indexOf(editor) + (forward ? 1 : -1)] ?? null;
};

/**
 * Moves the caret (or, with `extend`, the selection's focus) past the start or end of its
 * paragraph into the neighbouring paragraph within `root`. Browsers stop at a paragraph edge
 * because of the non-editable type controls between paragraphs. False when the focus is not at
 * that edge or there is no neighbouring paragraph, so the browser default applies.
 */
export const stepAcrossParagraphEdge = (
  root: HTMLElement,
  direction: "backward" | "forward",
  extend: boolean,
) => {
  const selection = window.getSelection();
  if (!selection || (!extend && !selection.isCollapsed)) return false;
  const forward = direction === "forward";
  const editor = editorWithFocusAtEdge(selection, root, forward);
  const neighbour = editor && neighbouringEditor(root, editor, forward);
  if (!neighbour) return false;
  const target = paragraphBoundary(neighbour, !forward);
  if (extend) selection.extend(target.startContainer, target.startOffset);
  else selectOnly(target);
  return true;
};

/**
 * Selects the text of every paragraph in an editing host, from the start of the first to the
 * end of the last. The browser's own Select All on a host that spans pages leaves the caret
 * collapsed at the start of the first page instead; false when the host has no paragraphs.
 */
export const selectAllParagraphs = (host: HTMLElement) => {
  const editors = host.querySelectorAll<HTMLElement>(".paragraph-editor[data-paragraph-id]");
  const first = editors[0];
  const last = editors[editors.length - 1];
  if (!first || !last) return false;
  const range = document.createRange();
  range.setStart(first, 0);
  range.setEnd(last, last.childNodes.length);
  selectOnly(range);
  return true;
};
