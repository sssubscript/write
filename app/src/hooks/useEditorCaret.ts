import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { focusParagraphStart, placeCaret, selectedEditorParagraphId } from "../lib/caret";
import type { ScreenplayParagraph } from "../lib/fdx";

export type PendingCaret = { paragraphId: string; offset: number };

/**
 * Keeps the editor's caret where the user expects it across re-renders of the shared document:
 * focuses newly created paragraphs, restores the caret after programmatic edits, and tracks the
 * paragraph the selection is in.
 */
export function useEditorCaret(
  paragraphs: ScreenplayParagraph[],
  focusParagraphId: string | null,
  setFocusParagraphId: (paragraphId: string | null) => void,
) {
  const [activeParagraphId, setActiveParagraphId] = useState<string | null>(null);
  const pendingCaret = useRef<PendingCaret | null>(null);

  // Re-run when paragraphs are added.
  useLayoutEffect(() => {
    if (!focusParagraphId || !focusParagraphStart(focusParagraphId)) return;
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
