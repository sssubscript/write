import { closestFromNode, textOffsetIn } from "./dom_selection";

/** The text node and offset inside it for a text offset counted across `root`'s text. */
export const textPosition = (root: Node, offset: number) => {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let remaining = offset;
  let node = walker.nextNode();
  while (node && remaining > node.textContent!.length) {
    remaining -= node.textContent!.length;
    node = walker.nextNode();
  }
  return node ? { node, offset: remaining } : null;
};

/**
 * Viewport rectangle of a caret at a text offset inside a paragraph editor. An empty paragraph,
 * or an offset the browser gives no box for, falls back to the editor's own top-left corner.
 */
export const caretRectIn = (editor: HTMLElement, offset: number) => {
  const position = textPosition(editor, offset);
  const editorRect = editor.getBoundingClientRect();
  if (!position) return { left: editorRect.left, top: editorRect.top };
  const range = document.createRange();
  range.setStart(position.node, position.offset);
  range.collapse(true);
  const rect = range.getClientRects()[0] ?? range.getBoundingClientRect();
  if (!rect || (!rect.left && !rect.top && !rect.height))
    return { left: editorRect.left, top: editorRect.top };
  return { left: rect.left, top: rect.top };
};

/**
 * The local caret as a paragraph id and text offsets for sharing with collaborators: the
 * paragraph holding the selection's focus (`head`), and the anchor's offset when it lies in the
 * same paragraph (otherwise the head). Null when the editing host is not focused or the focus is
 * not inside a paragraph editor.
 */
export const editorCursor = () => {
  const selection = window.getSelection();
  const host = document.activeElement?.closest(".screenplay-editable");
  const focusNode = selection?.focusNode;
  if (!selection || !focusNode || !host) return null;
  const editor = closestFromNode(focusNode, ".paragraph-editor[data-paragraph-id]");
  if (!editor?.dataset.paragraphId || !host.contains(editor)) return null;
  const head = textOffsetIn(editor, focusNode, selection.focusOffset);
  const anchorNode = selection.anchorNode;
  const anchor =
    anchorNode && editor.contains(anchorNode)
      ? textOffsetIn(editor, anchorNode, selection.anchorOffset)
      : head;
  return { paragraphId: editor.dataset.paragraphId, anchor, head };
};
