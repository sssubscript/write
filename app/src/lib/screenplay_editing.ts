import type { RefObject } from "react";
import type { FocusParagraph, PendingCaret } from "../hooks/useEditorCaret";
import { focusParagraphEditor, placeCaret } from "./caret";
import {
  crossParagraphSelection,
  editedParagraphElement,
  paragraphEditorSelector,
  selectedParagraphRanges,
  selectionEndOffsetWithin,
  selectionOffsetsWithin,
} from "./dom_selection";
import type { ScreenplayParagraph } from "./fdx";
import type { LocalProject } from "./project";
import {
  formatScreenplayClipboardHtml,
  formatScreenplayClipboardText,
  pastedParagraphs,
} from "./screenplay_clipboard";
import { pasteIntoParagraph } from "./screenplay_paste";

/** What editing the screenplay in Write mode acts on: the project and the paragraphs on screen. */
export type ScreenplayEditing = {
  project: LocalProject;
  paragraphs: ScreenplayParagraph[];
  pendingCaret: RefObject<PendingCaret | null>;
  focusParagraph: FocusParagraph;
};

type ParagraphEditing = Pick<ScreenplayEditing, "project" | "paragraphs" | "pendingCaret">;

// Replacing a selection that spans paragraphs joins the first and last around `insert` and drops
// those between, in the shared document rather than only on screen. Resolves to the joined
// paragraph and caret once the dropped paragraphs are gone, or null without such a selection.
export const replaceAcrossParagraphs = (
  { project, paragraphs, pendingCaret }: ParagraphEditing,
  insert: string,
) => {
  const selection = crossParagraphSelection(paragraphs);
  if (!selection) return null;
  const startParagraph = paragraphs[selection.startIndex];
  const endParagraph = paragraphs[selection.endIndex];
  const before = startParagraph.text.slice(0, selection.startOffset);
  const text = `${before}${insert}${endParagraph.text.slice(selection.endOffset)}`;
  const caret = before.length + insert.length;
  pendingCaret.current = { paragraphId: startParagraph.id, offset: caret };
  project.updateParagraph(startParagraph.id, text);
  return (async () => {
    for (let index = selection.endIndex; index > selection.startIndex; index -= 1) {
      await project.deleteParagraph(paragraphs[index].id);
    }
    // Dropping paragraphs can re-render the page as a new editable host, which loses focus, so
    // put the caret back in the joined paragraph for the keys that follow.
    focusParagraphEditor(startParagraph.id, false);
    placeCaret(startParagraph.id, caret);
    return { paragraph: { ...startParagraph, text }, text, caret };
  })();
};

// The paragraph a paste lands in and the selected range it replaces, after joining a
// selection that spans paragraphs.
const pasteTarget = async (
  event: React.ClipboardEvent<HTMLDivElement>,
  editing: ParagraphEditing,
) => {
  const joining = replaceAcrossParagraphs(editing, "");
  if (joining) {
    const { paragraph, caret } = await joining;
    return { paragraph, start: caret, end: caret };
  }
  const element = editedParagraphElement(event.target);
  const paragraph = editing.paragraphs.find((item) => item.id === element?.dataset.paragraphId);
  if (!element || !paragraph) return null;
  return {
    paragraph: { ...paragraph, text: element.textContent || "" },
    ...selectionOffsetsWithin(element),
  };
};

// The browser's own paste inserts HTML blocks the document never sees, so apply the
// clipboard through the project API instead.
export const pasteClipboard = async (
  event: React.ClipboardEvent<HTMLDivElement>,
  editing: ScreenplayEditing,
) => {
  event.preventDefault();
  const pasted = pastedParagraphs({
    html: event.clipboardData.getData("text/html"),
    text: event.clipboardData.getData("text/plain"),
  });
  // One undo removes the whole paste, along with any selection it replaced across paragraphs.
  const pasting = await editing.project.asOneUndoStep(async () => {
    const target = await pasteTarget(event, editing);
    if (!target) return null;
    const caret = await pasteIntoParagraph(
      editing.project,
      target.paragraph,
      target.start,
      target.end,
      pasted,
    );
    return { target, caret };
  });
  if (!pasting) return;
  const { target, caret } = pasting;
  // The pasted paragraphs have already rendered by now, so no later document change would
  // restore a pending caret; place it directly unless its paragraph is not on screen yet.
  if (focusParagraphEditor(caret.paragraphId, true) && placeCaret(caret.paragraphId, caret.offset))
    return;
  editing.pendingCaret.current = caret;
  if (caret.paragraphId !== target.paragraph.id) editing.focusParagraph(caret.paragraphId, true);
};

// Input events fire on the contentEditable host rather than the paragraph being typed in,
// so resolve the edited paragraph from the selection and push its text into the shared doc.
export const syncEditedParagraph = (
  event: React.FormEvent<HTMLDivElement>,
  { project, pendingCaret }: ParagraphEditing,
) => {
  const paragraphElement = editedParagraphElement(event.target);
  const paragraphId = paragraphElement?.dataset.paragraphId;
  if (!paragraphElement || !paragraphId) return;
  const offset = selectionEndOffsetWithin(paragraphElement);
  if (offset !== null) pendingCaret.current = { paragraphId, offset };
  project.updateParagraph(paragraphId, paragraphElement.textContent || "");
};

// Copies the selected screenplay text with its layout, as plain text and as styled HTML.
export const copyScreenplaySelection = (
  event: React.ClipboardEvent<HTMLDivElement>,
  paragraphs: ScreenplayParagraph[],
) => {
  const selected = selectedParagraphRanges(paragraphEditorSelector, paragraphs).map(
    ({ paragraph, start, end }) => ({
      type: paragraph.type,
      text: paragraph.text.slice(start, end),
    }),
  );
  if (!selected.length) return;
  event.preventDefault();
  event.clipboardData.setData("text/plain", formatScreenplayClipboardText(selected));
  event.clipboardData.setData("text/html", formatScreenplayClipboardHtml(selected));
};

// Cutting a selection that spans paragraphs copies it like Copy, then removes it from the
// document. A cut within one paragraph is left to the browser and synced as input.
export const cutAcrossParagraphs = (
  event: React.ClipboardEvent<HTMLDivElement>,
  editing: ParagraphEditing,
) => {
  if (!crossParagraphSelection(editing.paragraphs)) return;
  copyScreenplaySelection(event, editing.paragraphs);
  event.preventDefault();
  void replaceAcrossParagraphs(editing, "");
};
