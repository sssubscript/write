import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { focusParagraphEditor, placeCaret, selectedEditorParagraphId } from "../lib/caret";
import type { ScreenplayParagraph } from "../lib/fdx";
import { currentKeptCaret, type KeptCaret, keepCaretAcrossTextChange } from "../lib/kept_caret";

export type PendingCaret = { paragraphId: string; offset: number };

/** A text range inside one paragraph, as offsets into its text. */
export type TextRange = { start: number; end: number };

/**
 * Requests focus for a paragraph, with the caret at its start, at its end (`true`), or over a
 * text range in it.
 */
export type FocusParagraph = (paragraphId: string | null, at?: boolean | TextRange) => void;

/** The paragraph to focus after the next render, and where to put the caret in it. */
export function useFocusRequest() {
  const [focusParagraphId, setFocusParagraphId] = useState<string | null>(null);
  // Where the next `focusParagraphId` focus puts the caret: its start, its end, or a range.
  const focusParagraphAt = useRef<boolean | TextRange>(false);
  const focusParagraph: FocusParagraph = (paragraphId, at = false) => {
    focusParagraphAt.current = at;
    setFocusParagraphId(paragraphId);
  };
  return { focusParagraphId, setFocusParagraphId, focusParagraphAt, focusParagraph };
}

/**
 * Keeps the editor's caret where the user expects it across re-renders of the shared document:
 * focuses newly created paragraphs, restores the caret after programmatic edits, and tracks the
 * paragraph the selection is in.
 */
export function useEditorCaret(
  paragraphs: ScreenplayParagraph[],
  focusRequest: ReturnType<typeof useFocusRequest>,
) {
  const { focusParagraphId, setFocusParagraphId, focusParagraphAt } = focusRequest;
  const [activeParagraphId, setActiveParagraphId] = useState<string | null>(null);
  const pendingCaret = useRef<PendingCaret | null>(null);
  // The caret as of the last render or selection change, to keep it in place when a
  // collaborator's change rewrites its paragraph.
  const keptCaret = useRef<KeptCaret | null>(null);

  // Re-run when paragraphs are added.
  useLayoutEffect(() => {
    if (!focusParagraphId) return;
    const at = focusParagraphAt.current;
    if (!focusParagraphEditor(focusParagraphId, at === true)) return;
    if (typeof at === "object") placeCaret(focusParagraphId, at.start, at.end);
    focusParagraphAt.current = false;
    setActiveParagraphId(focusParagraphId);
    setFocusParagraphId(null);
  }, [focusParagraphId, paragraphs.length]);

  // Restore after each document change: where a local edit left it, or, when a collaborator
  // changed the caret's paragraph, where it was in that paragraph's text.
  useLayoutEffect(() => {
    const nextCaret = pendingCaret.current;
    if (nextCaret) {
      if (placeCaret(nextCaret.paragraphId, nextCaret.offset)) pendingCaret.current = null;
    } else {
      const kept = keptCaret.current;
      const text = paragraphs.find((paragraph) => paragraph.id === kept?.paragraphId)?.text;
      keepCaretAcrossTextChange(kept, text);
    }
    keptCaret.current = currentKeptCaret();
  }, [paragraphs]);

  useEffect(() => {
    const updateActiveParagraph = () => {
      const paragraphId = selectedEditorParagraphId();
      if (paragraphId !== undefined) setActiveParagraphId(paragraphId);
      keptCaret.current = currentKeptCaret();
    };
    document.addEventListener("selectionchange", updateActiveParagraph);
    return () => document.removeEventListener("selectionchange", updateActiveParagraph);
  }, []);

  return { pendingCaret, activeParagraphId, setActiveParagraphId };
}
