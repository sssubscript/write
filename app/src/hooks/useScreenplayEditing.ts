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
} from "../lib/screenplay_clipboard";
import { type WritingKeyContext, writingKeyAction } from "../lib/writing_keys";
import type { PendingCaret } from "./useEditorCaret";

const isDeletionKey = (key: string) => key === "Backspace" || key === "Delete";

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
  const startParagraph = paragraphs[deletion.startIndex];
  const endParagraph = paragraphs[deletion.endIndex];
  event.preventDefault();
  pendingCaret.current = { paragraphId: startParagraph.id, offset: deletion.startOffset };
  project.updateParagraph(
    startParagraph.id,
    `${startParagraph.text.slice(0, deletion.startOffset)}${endParagraph.text.slice(deletion.endOffset)}`,
  );
  void (async () => {
    for (let index = deletion.endIndex; index > deletion.startIndex; index -= 1) {
      await project.deleteParagraph(paragraphs[index].id);
    }
  })();
  return true;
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
  setFocusParagraphId: (paragraphId: string | null) => void;
}) {
  const { project, paragraphs, pendingCaret, setFocusParagraphId } = options;
  const writing = options.mode === "write";

  const insertElement = async (afterId: string, type: ParagraphType) => {
    if (!project) return;
    setFocusParagraphId(await project.insertParagraph(afterId, type));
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
      focusParagraph: setFocusParagraphId,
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

  return { insertElement, handleScreenplayKey, handleScreenplayInput, copyFormattedSelection };
}
