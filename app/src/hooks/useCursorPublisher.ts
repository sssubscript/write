import { useEffect } from "react";
import { editorCursor } from "../lib/caret_geometry";
import type { LocalProject } from "../lib/project";

/**
 * Shares the local caret with collaborators as the selection moves in the Write-mode editor, and
 * clears it when the editor loses focus. Only publishes when the caret actually changes.
 */
export function useCursorPublisher(project: LocalProject | null) {
  useEffect(() => {
    if (!project) return;
    let published: string | null = null;
    const publish = () => {
      const cursor = editorCursor();
      const key = cursor ? `${cursor.paragraphId}:${cursor.anchor}:${cursor.head}` : "";
      if (key === published) return;
      published = key;
      if (cursor) project.setCursor(cursor.paragraphId, cursor.anchor, cursor.head);
      else project.clearCursor();
    };
    // During focusout the old element may still be active, so check once focus has settled.
    let pendingBlur: ReturnType<typeof setTimeout> | undefined;
    const publishAfterBlur = () => {
      clearTimeout(pendingBlur);
      pendingBlur = setTimeout(publish, 0);
    };
    document.addEventListener("selectionchange", publish);
    document.addEventListener("focusin", publish);
    document.addEventListener("focusout", publishAfterBlur);
    return () => {
      clearTimeout(pendingBlur);
      document.removeEventListener("selectionchange", publish);
      document.removeEventListener("focusin", publish);
      document.removeEventListener("focusout", publishAfterBlur);
      if (published) project.clearCursor();
    };
  }, [project]);
}
