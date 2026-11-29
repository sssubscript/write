import type { RefObject } from "react";
import { focusParagraphEditor, placeCaret } from "../lib/caret";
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

// A key that types one character, rather than a shortcut, a dead key, or a named key.
const typesCharacter = (event: React.KeyboardEvent<HTMLDivElement>) =>
  event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey;

type ParagraphEditing = {
  project: LocalProject;
  paragraphs: ScreenplayParagraph[];
  pendingCaret: RefObject<PendingCaret | null>;
};

// Replacing a selection that spans paragraphs joins the first and last around `insert` and drops
// those between, in the shared document rather than only on screen. Resolves to the joined
// paragraph and caret once the dropped paragraphs are gone, or null without such a selection.
const replaceAcrossParagraphs = (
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
const pasteClipboard = async (
  event: React.ClipboardEvent<HTMLDivElement>,
  editing: ParagraphEditing,
  focusParagraph: FocusParagraph,
) => {
  event.preventDefault();
  const pasted = pastedParagraphs({
    html: event.clipboardData.getData("text/html"),
    text: event.clipboardData.getData("text/plain"),
  });
  const target = await pasteTarget(event, editing);
  if (!target) return;
  const caret = await pasteIntoParagraph(
    editing.project,
    target.paragraph,
    target.start,
    target.end,
    pasted,
  );
  // The pasted paragraphs have already rendered by now, so no later document change would
  // restore a pending caret; place it directly unless its paragraph is not on screen yet.
  if (focusParagraphEditor(caret.paragraphId, true) && placeCaret(caret.paragraphId, caret.offset))
    return;
  editing.pendingCaret.current = caret;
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

  const writingKeyContext = (
    event: React.KeyboardEvent<HTMLDivElement>,
    paragraph: ScreenplayParagraph,
    text: string,
    selection: { start: number; end: number },
  ): WritingKeyContext | null =>
    project && {
      key: event.key,
      shiftKey: event.shiftKey,
      paragraph,
      paragraphs,
      text,
      ...selection,
      project,
      setCaret: (offset) => {
        pendingCaret.current = { paragraphId: paragraph.id, offset };
      },
      focusParagraph,
      insertElement,
    };

  // Typing, deleting, or pressing Enter over a selection that spans paragraphs replaces it in
  // the document; the browser default would only remove the paragraphs from the page.
  const replaceSelectionAcrossElements = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!project || event.nativeEvent.isComposing) return false;
    const enter = event.key === "Enter";
    if (!enter && !isDeletionKey(event.key) && !typesCharacter(event)) return false;
    const replaced = replaceAcrossParagraphs(
      { project, paragraphs, pendingCaret },
      typesCharacter(event) ? event.key : "",
    );
    if (!replaced) return false;
    event.preventDefault();
    if (enter) {
      // Enter then acts on the joined paragraph as it would at a collapsed caret.
      void replaced.then(async ({ paragraph, text, caret }) => {
        const context = writingKeyContext(event, paragraph, text, { start: caret, end: caret });
        if (context) await writingKeyAction(context)?.run(context);
      });
    }
    return true;
  };

  const handleWritingKey = async (
    event: React.KeyboardEvent<HTMLDivElement>,
    paragraph: ScreenplayParagraph,
    target: HTMLElement,
  ) => {
    if (event.nativeEvent.isComposing) return;
    const context = writingKeyContext(
      event,
      paragraph,
      target.textContent || "",
      selectionOffsetsWithin(target),
    );
    if (context) await runWritingKey(event, context);
  };

  const handleScreenplayKey = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!writing || replaceSelectionAcrossElements(event)) return;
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
    void pasteClipboard(event, { project, paragraphs, pendingCaret }, focusParagraph);
  };

  // Cutting a selection that spans paragraphs copies it like Copy, then removes it from the
  // document. A cut within one paragraph is left to the browser and synced as input.
  const cutFormattedSelection = (event: React.ClipboardEvent<HTMLDivElement>) => {
    if (!writing || !project || !crossParagraphSelection(paragraphs)) return;
    copyScreenplaySelection(event, paragraphs);
    event.preventDefault();
    void replaceAcrossParagraphs({ project, paragraphs, pendingCaret }, "");
  };

  return {
    insertElement,
    handleScreenplayKey,
    handleScreenplayInput,
    copyFormattedSelection,
    pastePlainOrScreenplayText,
    cutFormattedSelection,
  };
}
