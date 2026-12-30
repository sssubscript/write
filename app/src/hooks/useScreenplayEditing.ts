import type { RefObject } from "react";
import type { EditorMode } from "../lib/editor_mode";
import type { ParagraphType, ScreenplayParagraph } from "../lib/fdx";
import { guardNativeEdit, revertNativeHistoryInput } from "../lib/native_edits";
import type { LocalProject } from "../lib/project";
import {
  copyScreenplaySelection,
  cutScreenplaySelection,
  pasteClipboard,
  type ScreenplayEditing,
  syncEditedParagraph,
} from "../lib/screenplay_editing";
import { handleScreenplayKey, insertElement } from "../lib/screenplay_keys";
import type { FocusParagraph, PendingCaret } from "./useEditorCaret";

/** Keyboard, input and clipboard handling for the contentEditable screenplay in Write mode. */
export function useScreenplayEditing(options: {
  project: LocalProject | null;
  mode: EditorMode;
  paragraphs: ScreenplayParagraph[];
  pendingCaret: RefObject<PendingCaret | null>;
  focusParagraph: FocusParagraph;
}) {
  const { project, paragraphs, pendingCaret, focusParagraph } = options;
  const editing: ScreenplayEditing | null = project && {
    project,
    paragraphs,
    pendingCaret,
    focusParagraph,
  };
  // Keys, input, paste and cut only edit the document in Write mode.
  const writing = options.mode === "write" ? editing : null;

  return {
    insertElement: async (afterId: string, type: ParagraphType) => {
      if (editing) await insertElement(editing, afterId, type);
    },
    handleScreenplayKey: (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (writing) handleScreenplayKey(writing, event);
    },
    guardNativeEdit: (event: InputEvent) => {
      if (writing) guardNativeEdit(event, writing);
    },
    handleScreenplayInput: (event: React.FormEvent<HTMLDivElement>) => {
      if (!writing) return;
      if (revertNativeHistoryInput(event.nativeEvent as InputEvent, event.currentTarget, writing))
        return;
      syncEditedParagraph(event, writing);
    },
    copyFormattedSelection: (event: React.ClipboardEvent<HTMLDivElement>) =>
      copyScreenplaySelection(event, paragraphs),
    pastePlainOrScreenplayText: (event: React.ClipboardEvent<HTMLDivElement>) => {
      if (writing) void pasteClipboard(event, writing);
    },
    cutFormattedSelection: (event: React.ClipboardEvent<HTMLDivElement>) => {
      if (writing) cutScreenplaySelection(event, writing);
    },
  };
}
