import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { focusParagraphEditor, placeCaret, selectedEditorParagraphId } from "../lib/caret";
import type { ScreenplayParagraph } from "../lib/fdx";

export type PendingCaret = { paragraphId: string; offset: number };

/** Requests focus for a paragraph, with the caret at its start or, with `atEnd`, its end. */
export type FocusParagraph = (paragraphId: string | null, atEnd?: boolean) => void;

/** The paragraph to focus after the next render, and where to put the caret in it. */
export function useFocusRequest() {
  const [focusParagraphId, setFocusParagraphId] = useState<string | null>(null);
  // Whether the next `focusParagraphId` focus puts the caret at the end instead of the start.
  const focusParagraphAtEnd = useRef(false);
  const focusParagraph: FocusParagraph = (paragraphId, atEnd = false) => {
    focusParagraphAtEnd.current = atEnd;
    setFocusParagraphId(paragraphId);
  };
  return { focusParagraphId, setFocusParagraphId, focusParagraphAtEnd, focusParagraph };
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
  const { focusParagraphId, setFocusParagraphId, focusParagraphAtEnd } = focusRequest;
  const [activeParagraphId, setActiveParagraphId] = useState<string | null>(null);
  const pendingCaret = useRef<PendingCaret | null>(null);

  // Re-run when paragraphs are added.
  useLayoutEffect(() => {
    if (!focusParagraphId) return;
    if (!focusParagraphEditor(focusParagraphId, focusParagraphAtEnd.current)) return;
    focusParagraphAtEnd.current = false;
    setActiveParagraphId(focusParagraphId);
    setFocusParagraphId(null);
  }, [focusParagraphId, paragraphs.length]);

  // Restore after each document change.
  useLayoutEffect(() => {
    const nextCaret = pendingCaret.current;
    if (nextCaret && placeCaret(nextCaret.paragraphId, nextCaret.offset))
      pendingCaret.current = null;
  }, [paragraphs]);

  useEffect(() => {
    const updateActiveParagraph = () => {
      const paragraphId = selectedEditorParagraphId();
      if (paragraphId !== undefined) setActiveParagraphId(paragraphId);
    };
    document.addEventListener("selectionchange", updateActiveParagraph);
    return () => document.removeEventListener("selectionchange", updateActiveParagraph);
  }, []);

  return { pendingCaret, activeParagraphId, setActiveParagraphId };
}
