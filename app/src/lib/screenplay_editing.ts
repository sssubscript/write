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
import { normalizeStyledRuns, type ScreenplayParagraph, sliceStyledRuns } from "./fdx";
import type { LocalProject } from "./project";
import {
  formatScreenplayClipboardHtml,
  formatScreenplayClipboardText,
  pastedParagraphs,
} from "./screenplay_clipboard";
import { applyPaste } from "./screenplay_paste";

/** What editing the screenplay in Write mode acts on: the project and the paragraphs on screen. */
export type ScreenplayEditing = {
  project: LocalProject;
  paragraphs: ScreenplayParagraph[];
  pendingCaret: RefObject<PendingCaret | null>;
  focusParagraph: FocusParagraph;
};

type ParagraphEditing = Pick<ScreenplayEditing, "project" | "paragraphs" | "pendingCaret">;

// Joins a selection that spans paragraphs around `insert` and drops the paragraphs between, in
// the shared document rather than only on screen. Every change is made synchronously, so a
// caller's `asOneUpdate` sends them in one update; signing still in progress goes in `signing`.
// Returns the joined paragraph and caret, or null without such a selection.
const joinAcrossParagraphs = (
  { project, paragraphs, pendingCaret }: ParagraphEditing,
  insert: string,
  signing: Promise<unknown>[],
) => {
  const selection = crossParagraphSelection(paragraphs);
  if (!selection) return null;
  const startParagraph = paragraphs[selection.startIndex];
  const endParagraph = paragraphs[selection.endIndex];
  const before = startParagraph.text.slice(0, selection.startOffset);
  const text = `${before}${insert}${endParagraph.text.slice(selection.endOffset)}`;
  const caret = before.length + insert.length;
  pendingCaret.current = { paragraphId: startParagraph.id, offset: caret };
  // The notes on the end paragraph's kept text move with it into the joined paragraph (#403).
  // The start paragraph's text from the selection on is replaced, so its notes end there (#418).
  signing.push(
    project.joinParagraph(
      startParagraph.id,
      text,
      { paragraphId: endParagraph.id, keptFrom: selection.endOffset, offset: caret },
      { start: before.length, end: startParagraph.text.length },
    ),
  );
  for (let index = selection.endIndex - 1; index > selection.startIndex; index -= 1)
    signing.push(project.deleteParagraph(paragraphs[index].id));
  // The joined paragraph's styles, so a paste that moves the end paragraph's kept text on keeps
  // them (#477).
  const styles = normalizeStyledRuns(
    [
      ...(sliceStyledRuns(startParagraph.styles, 0, before.length) ?? []),
      ...(
        sliceStyledRuns(endParagraph.styles, selection.endOffset, endParagraph.text.length) ?? []
      ).map((run) => ({ ...run, start: run.start + caret, end: run.end + caret })),
    ],
    text.length,
  );
  return { paragraph: { ...startParagraph, text, styles }, text, caret };
};

// Replacing a selection that spans paragraphs joins the first and last around `insert` and drops
// those between, reaching collaborators as one update. Resolves to the joined paragraph and
// caret once the dropped paragraphs are gone, or is null without such a selection.
export const replaceAcrossParagraphs = (editing: ParagraphEditing, insert: string) => {
  const signing: Promise<unknown>[] = [];
  const joined = editing.project.asOneUpdate(() => joinAcrossParagraphs(editing, insert, signing));
  if (!joined) return null;
  return (async () => {
    await Promise.all(signing);
    // Dropping paragraphs can re-render the page as a new editable host, which loses focus, so
    // put the caret back in the joined paragraph for the keys that follow.
    focusParagraphEditor(joined.paragraph.id, false);
    placeCaret(joined.paragraph.id, joined.caret);
    return joined;
  })();
};

// The paragraph a paste lands in and the selected range it replaces. A selection that spans
// paragraphs is joined first, synchronously, so the join and the paste go in as one update.
const pasteTarget = (
  event: React.ClipboardEvent<HTMLDivElement>,
  editing: ParagraphEditing,
  signing: Promise<unknown>[],
) => {
  const joined = joinAcrossParagraphs(editing, "", signing);
  if (joined) return { paragraph: joined.paragraph, start: joined.caret, end: joined.caret };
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
  // Collaborators receive it as one update too: joining the selection and the paste both change
  // the document before any signing is awaited.
  const pasting = await editing.project.asOneUndoStep(async () => {
    const signing: Promise<unknown>[] = [];
    const applied = editing.project.asOneUpdate(() => {
      const target = pasteTarget(event, editing, signing);
      if (!target) return null;
      const { paragraph, start, end } = target;
      const caret = applyPaste(editing.project, paragraph, start, end, { pasted, signing });
      return { target, caret };
    });
    await Promise.all(signing);
    return applied;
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

// Copies the selected screenplay text with its layout and inline styles, as plain text and as
// styled HTML. Returns whether there was a selection to copy.
export const copyScreenplaySelection = (
  event: React.ClipboardEvent<HTMLDivElement>,
  paragraphs: ScreenplayParagraph[],
) => {
  const selected = selectedParagraphRanges(paragraphEditorSelector, paragraphs).map(
    ({ paragraph, start, end }) => {
      const styles = sliceStyledRuns(paragraph.styles, start, end);
      return {
        type: paragraph.type,
        text: paragraph.text.slice(start, end),
        ...(styles && { styles }),
      };
    },
  );
  if (!selected.length) return false;
  event.preventDefault();
  event.clipboardData.setData("text/plain", formatScreenplayClipboardText(selected));
  event.clipboardData.setData("text/html", formatScreenplayClipboardHtml(selected));
  return true;
};

// Removes the selection inside one paragraph from the document, leaving the caret where it was.
const deleteWithinParagraph = (
  event: React.ClipboardEvent<HTMLDivElement>,
  { project, pendingCaret }: ParagraphEditing,
) => {
  const element = editedParagraphElement(event.target);
  const paragraphId = element?.dataset.paragraphId;
  if (!element || !paragraphId) return;
  const { start, end } = selectionOffsetsWithin(element);
  if (start === end) return;
  const text = element.textContent || "";
  pendingCaret.current = { paragraphId, offset: start };
  project.updateParagraph(paragraphId, `${text.slice(0, start)}${text.slice(end)}`, { start, end });
};

// Cut copies the selection like Copy, with its element types and styles, then removes it from
// the document: a selection that spans paragraphs joins them, one within a paragraph is deleted.
export const cutScreenplaySelection = (
  event: React.ClipboardEvent<HTMLDivElement>,
  editing: ParagraphEditing,
) => {
  const across = Boolean(crossParagraphSelection(editing.paragraphs));
  const copied = copyScreenplaySelection(event, editing.paragraphs);
  if (across) {
    event.preventDefault();
    void replaceAcrossParagraphs(editing, "");
  } else if (copied) deleteWithinParagraph(event, editing);
};
