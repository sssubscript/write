import { useEffect } from "react";
import { annotationToolForKey } from "../lib/annotation_tools";
import type { EditorMode } from "../lib/editor_mode";
import { createEditorScope } from "../lib/editor_scope";
import type { AnnotationKind } from "../lib/project";

const isPlainKeyPress = (event: KeyboardEvent) =>
  !(event.metaKey || event.ctrlKey || event.altKey || event.repeat);

const targetAcceptsText = (event: KeyboardEvent) => {
  const target = event.target instanceof HTMLElement ? event.target : null;
  return Boolean(
    target?.isContentEditable || target?.closest("[role=dialog], input, textarea, select"),
  );
};

/** In Annotate mode, H, S, R and C pick the matching markup tool. */
export function useToolShortcuts(
  shell: HTMLElement | null,
  mode: EditorMode,
  setTool: (tool: AnnotationKind) => void,
) {
  useEffect(() => {
    if (!shell || mode !== "annotate") return;
    const scope = createEditorScope(shell);
    const handleToolShortcut = (event: KeyboardEvent) => {
      if (!isPlainKeyPress(event) || targetAcceptsText(event) || !scope.owns(event)) return;
      const match = annotationToolForKey(event.key);
      if (!match) return;
      event.preventDefault();
      setTool(match.kind);
    };
    window.addEventListener("keydown", handleToolShortcut);
    return () => {
      window.removeEventListener("keydown", handleToolShortcut);
      scope.dispose();
    };
  }, [mode, shell]);
}
