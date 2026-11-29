import type { RefObject } from "react";
import {
  crossParagraphSelection,
  editedParagraphElement,
  paragraphEditorSelector,
  selectedParagraphRanges,
  selectionEndOffsetWithin,
  selectionOffsetsWithin,
} from "../lib/dom_selection";
import type { EditorMode } from "../lib/editor_mode";
import type { ParagraphType, ScreenplayParagraph } from "../lib/fdx";
import type { LocalProject } from "../lib/project";
import {
  formatScreenplayClipboardHtml,
  formatScreenplayClipboardText,
  pastedParagraphs,
} from "../lib/screenplay_clipboard";
import { pasteIntoParagraph } from "../lib/screenplay_paste";
import { type WritingKeyContext, writingKeyAction } from "../lib/writing_keys";
import type { FocusParagraph, PendingCaret } from "./useEditorCaret";

const isDeletionKey = (key: string) => key === "Backspace" || key === "Delete";

type ParagraphSelection = NonNullable<ReturnType<typeof crossParagraphSelection>>;

// Joins the first and last paragraphs of a selection that spans paragraphs and drops those
// between, returning the joined paragraph with the caret offset where the selection was.
const joinSelectedParagraphs = (
  project: LocalProject,
  paragraphs: ScreenplayParagraph[],
  selection: ParagraphSelection,
) => {
  const startParagraph = paragraphs[selection.startIndex];
  const endParagraph = paragraphs[selection.endIndex];
  const text = `${startParagraph.text.slice(0, selection.startOffset)}${endParagraph.text.slice(selection.endOffset)}`;
  project.updateParagraph(startParagraph.id, text);
  const deleted = (async () => {
    for (let index = selection.endIndex; index > selection.startIndex; index -= 1) {
      await project.deleteParagraph(paragraphs[index].id);
    }
  })();
  return { paragraph: { ...startParagraph, text }, offset: selection.startOffset, deleted };
};

// Deleting a selection that spans paragraphs joins the first and last and drops those between.
const deleteAcrossParagraphs = (
  event: React.KeyboardEvent<HTMLDivElement>,
  project: LocalProject,
  paragraphs: ScreenplayParagraph[],
  pendingCaret: RefObject<PendingCaret | null>,
) => {
  if (!isDeletionKey(event.key)) return false;
  const deletion = crossParagraphSelection(paragraphs);
  if (!deletion) return false;
  event.preventDefault();
  pendingCaret.current = {
    paragraphId: paragraphs[deletion.startIndex].id,
    offset: deletion.startOffset,
  };
  void joinSelectedParagraphs(project, paragraphs, deletion).deleted;
  return true;
};

// The paragraph a paste lands in and the selected range it replaces, after joining a
// selection that spans paragraphs.
const pasteTarget = async (
  event: React.ClipboardEvent<HTMLDivElement>,
  project: LocalProject,
  paragraphs: ScreenplayParagraph[],
) => {
  const selection = crossParagraphSelection(paragraphs);
  if (selection) {
    const joined = joinSelectedParagraphs(project, paragraphs, selection);
    await joined.deleted;
    return { paragraph: joined.paragraph, start: joined.offset, end: joined.offset };
  }
  const element = editedParagraphElement(event.target);
  const paragraph = paragraphs.find((item) => item.id === element?.dataset.paragraphId);
  if (!element || !paragraph) return null;
  return {
    paragraph: { ...paragraph, text: element.textContent || "" },
    ...selectionOffsetsWithin(element),
  };
};

// The browser's own paste inserts HTML blocks the document never sees, so apply the
// clipboard through the project API instead.
const pasteClipboard = async (
  event: React.ClipboardEvent<HTMLDivElement>,
  project: LocalProject,
  paragraphs: ScreenplayParagraph[],
  pendingCaret: RefObject<PendingCaret | null>,
  focusParagraph: FocusParagraph,
) => {
  event.preventDefault();
  const pasted = pastedParagraphs({
    html: event.clipboardData.getData("text/html"),
    text: event.clipboardData.getData("text/plain"),
  });
  const target = await pasteTarget(event, project, paragraphs);
  if (!target) return;
  const caret = await pasteIntoParagraph(
    project,
    target.paragraph,
    target.start,
    target.end,
    pasted,
  );
  pendingCaret.current = caret;
  if (caret.paragraphId !== target.paragraph.id) focusParagraph(caret.paragraphId, true);
};

// Input events fire on the contentEditable host rather than the paragraph being typed in,
// so resolve the edited paragraph from the selection and push its text into the shared doc.
const syncEditedParagraph = (
  event: React.FormEvent<HTMLDivElement>,
  project: LocalProject,
  pendingCaret: RefObject<PendingCaret | null>,
) => {
  const paragraphElement = editedParagraphElement(event.target);
  const paragraphId = paragraphElement?.dataset.paragraphId;
  if (!paragraphElement || !paragraphId) return;
  const offset = selectionEndOffsetWithin(paragraphElement);
  if (offset !== null) pendingCaret.current = { paragraphId, offset };
  project.updateParagraph(paragraphId, paragraphElement.textContent || "");
};

const runWritingKey = async (
  event: React.KeyboardEvent<HTMLDivElement>,
  context: WritingKeyContext,
) => {
  const action = writingKeyAction(context);
  if (!action) return;
  event.preventDefault();
  await action.run(context);
};

// Copies the selected screenplay text with its layout, as plain text and as styled HTML.
const copyScreenplaySelection = (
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

/** Keyboard, input and clipboard handling for the contentEditable screenplay in Write mode. */
export function useScreenplayEditing(options: {
  project: LocalProject | null;
  mode: EditorMode;
  paragraphs: ScreenplayParagraph[];
  pendingCaret: RefObject<PendingCaret | null>;
  focusParagraph: FocusParagraph;
}) {
  const { project, paragraphs, pendingCaret, focusParagraph } = options;
  const writing = options.mode === "write";

  const insertElement = async (afterId: string, type: ParagraphType) => {
    if (!project) return;
    focusParagraph(await project.insertParagraph(afterId, type));
  };

  const deleteSelectionAcrossElements = (event: React.KeyboardEvent<HTMLDivElement>) =>
    project ? deleteAcrossParagraphs(event, project, paragraphs, pendingCaret) : false;

  const handleWritingKey = async (
    event: React.KeyboardEvent<HTMLDivElement>,
    paragraph: ScreenplayParagraph,
    target: HTMLElement,
  ) => {
    if (!project || event.nativeEvent.isComposing) return;
    await runWritingKey(event, {
      key: event.key,
      shiftKey: event.shiftKey,
      paragraph,
      paragraphs,
      text: target.textContent || "",
      ...selectionOffsetsWithin(target),
      project,
      setCaret: (offset) => {
        pendingCaret.current = { paragraphId: paragraph.id, offset };
      },
      focusParagraph,
      insertElement,
    });
  };

  const handleScreenplayKey = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!writing || deleteSelectionAcrossElements(event)) return;
    const paragraphElement = editedParagraphElement(event.target);
    const paragraph = paragraphs.find((item) => item.id === paragraphElement?.dataset.paragraphId);
    if (paragraph && paragraphElement) void handleWritingKey(event, paragraph, paragraphElement);
  };

  const handleScreenplayInput = (event: React.FormEvent<HTMLDivElement>) => {
    if (writing && project) syncEditedParagraph(event, project, pendingCaret);
  };

  const copyFormattedSelection = (event: React.ClipboardEvent<HTMLDivElement>) =>
    copyScreenplaySelection(event, paragraphs);

  const pastePlainOrScreenplayText = (event: React.ClipboardEvent<HTMLDivElement>) => {
    if (!writing || !project) return;
    void pasteClipboard(event, project, paragraphs, pendingCaret, focusParagraph);
  };

  return {
    insertElement,
    handleScreenplayKey,
    handleScreenplayInput,
    copyFormattedSelection,
    pastePlainOrScreenplayText,
  };
}
