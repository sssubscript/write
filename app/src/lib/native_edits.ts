import { closestFromNode, paragraphEditorSelector } from "./dom_selection";
import { replaceAcrossParagraphs, type ScreenplayEditing } from "./screenplay_editing";
import { formatInputStyle, toggleSelectionStyle } from "./text_style_commands";

type EditRange = Pick<AbstractRange, "startContainer" | "endContainer">;

// Whether `range` starts and ends inside the same paragraph editor, where the browser only
// changes that paragraph's text.
const withinOneParagraph = (range: EditRange) => {
  const start = closestFromNode(range.startContainer, paragraphEditorSelector);
  return Boolean(start) && start === closestFromNode(range.endContainer, paragraphEditorSelector);
};

/** Whether a native edit over `ranges` would change the page beyond one paragraph's text. */
export const editsBeyondOneParagraph = (ranges: readonly EditRange[]) =>
  ranges.some((range) => !withinOneParagraph(range));

// The ranges a native edit acts on: its target ranges, or the selection when it reports none.
const editRanges = (event: InputEvent): AbstractRange[] => {
  const targets = event.getTargetRanges?.() ?? [];
  if (targets.length) return targets;
  const selection = window.getSelection();
  return selection?.rangeCount ? [selection.getRangeAt(0)] : [];
};

const insertedText = (event: InputEvent) => {
  if (event.inputType.startsWith("delete")) return "";
  if (event.inputType === "insertText" || event.inputType === "insertReplacementText")
    return event.data ?? event.dataTransfer?.getData("text/plain") ?? "";
  return null;
};

const selectRange = (range: AbstractRange) => {
  const selection = window.getSelection();
  if (!selection) return;
  const live = document.createRange();
  live.setStart(range.startContainer, range.startOffset);
  live.setEnd(range.endContainer, range.endOffset);
  selection.removeAllRanges();
  selection.addRange(live);
};

// The browser's own Undo and Redo (Edit › Undo, the context menu, `execCommand("undo")`) would
// replay its contentEditable history, which Write's key handlers bypass, so they run Write's.
const historyActions: Record<string, "undo" | "redo"> = {
  historyUndo: "undo",
  historyRedo: "redo",
};

/**
 * Undoes the browser's own Undo or Redo after it has changed the page, for the script-run
 * `execCommand("undo")` and `execCommand("redo")`, which skip `beforeinput`: puts every paragraph
 * back to the document's text, then runs the document's undo history instead. React writes a
 * paragraph's text with `textContent`, so restoring it the same way keeps React in step. Returns
 * whether `event` was such an input.
 */
export const revertNativeHistoryInput = (
  event: InputEvent,
  host: HTMLElement,
  editing: ScreenplayEditing,
) => {
  const historyAction = historyActions[event.inputType];
  if (!historyAction) return false;
  const texts = new Map(editing.paragraphs.map((paragraph) => [paragraph.id, paragraph.text]));
  for (const editor of host.querySelectorAll<HTMLElement>(paragraphEditorSelector)) {
    const text = texts.get(editor.dataset.paragraphId ?? "");
    if (text !== undefined && editor.textContent !== text) editor.textContent = text;
  }
  editing.project[historyAction]();
  return true;
};

/**
 * Keeps native edits that bypass the key handlers, such as IME and on-screen keyboard input,
 * spellcheck replacements, the context menu's Delete, and drag and drop, from changing the page
 * beyond one paragraph's text. React owns the paragraph elements, so a browser edit that
 * removes one leaves React to remove it again later, which throws `NotFoundError` from
 * `removeChild`. Such an edit is applied to the document instead when it deletes or types text,
 * and cancelled otherwise. The browser's Undo and Redo run the document's undo history instead,
 * and its bold, italic and underline commands style the document.
 */
export const guardNativeEdit = (event: InputEvent, editing: ScreenplayEditing | null) => {
  const historyAction = historyActions[event.inputType];
  if (historyAction) {
    event.preventDefault();
    editing?.project[historyAction]();
    return;
  }
  // The browser's formatting commands, as from a context menu, style the document instead; those
  // Write has no style for are cancelled, as their markup would never reach the document.
  const style = formatInputStyle(event.inputType);
  if (style !== undefined) {
    event.preventDefault();
    if (style && editing) toggleSelectionStyle(editing.project, editing.paragraphs, style);
    return;
  }
  const ranges = editRanges(event);
  if (!editsBeyondOneParagraph(ranges)) return;
  event.preventDefault();
  const text = insertedText(event);
  if (!editing || text === null) return;
  // The edit may target more than the selection, as Backspace at a paragraph's start does.
  selectRange(ranges[0]);
  void replaceAcrossParagraphs(editing, text);
};
