import { useEffect, useRef } from "react";
import { selectedEditorCaret } from "../lib/caret";
import type { LocalProject } from "../lib/project";
import type { HistoryCaret } from "../lib/project_history_caret";
import type { FocusParagraph } from "./useEditorCaret";

// Events that come before an edit changes the text, so the caret read then is where it began.
const beforeEditEvents = ["keydown", "beforeinput", "paste", "cut", "drop"] as const;

/**
 * Lets Undo and Redo put the caret back where the change happened. Tracks the editor caret
 * before each edit (the browser moves it as the edit lands, and reports the move afterwards),
 * and focuses the editor at the caret an undo or redo restores, also after a toolbar click.
 */
export function useHistoryCaret(project: LocalProject | null, focusParagraph: FocusParagraph) {
  const focus = useRef(focusParagraph);
  focus.current = focusParagraph;

  useEffect(() => {
    if (!project) return;
    let last: HistoryCaret | null = null;
    const record = () => {
      last = selectedEditorCaret() ?? last;
    };
    document.addEventListener("selectionchange", record);
    for (const type of beforeEditEvents) document.addEventListener(type, record, true);
    project.trackHistoryCaret({
      current: () => last,
      restore: ({ paragraphId, offset }) =>
        focus.current(paragraphId, { start: offset, end: offset }),
    });
    return () => {
      project.trackHistoryCaret(null);
      document.removeEventListener("selectionchange", record);
      for (const type of beforeEditEvents) document.removeEventListener(type, record, true);
    };
  }, [project]);
}
