const placeholderAttribute = "data-line-break-placeholder";

const isPlaceholder = (node: Node | null): node is HTMLBRElement =>
  node instanceof HTMLBRElement && node.hasAttribute(placeholderAttribute);

/**
 * A trailing newline in a `pre-wrap` element has no line box, so a caret placed after it is
 * drawn, and text typed there is inserted, on the line above. Keeps a `<br>` after the text
 * exactly when it ends with a newline, giving the caret a line to sit on.
 *
 * The `<br>` is managed outside React because the browser may move or remove it while typing,
 * and it is never part of the text: `textContent` and selection offsets ignore it.
 */
export const syncLineBreakPlaceholder = (editor: HTMLElement) => {
  const wanted = (editor.textContent || "").endsWith("\n");
  for (const node of editor.querySelectorAll(`br[${placeholderAttribute}]`)) {
    if (!wanted || node !== editor.lastChild) node.remove();
  }
  if (wanted && !isPlaceholder(editor.lastChild)) {
    const placeholder = document.createElement("br");
    placeholder.setAttribute(placeholderAttribute, "");
    editor.append(placeholder);
  }
};
