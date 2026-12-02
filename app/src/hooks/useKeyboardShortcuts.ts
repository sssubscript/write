import { useEffect } from "react";
import type { EditorMode } from "../lib/editor_mode";
import { createEditorScope } from "../lib/editor_scope";
import type { LocalProject } from "../lib/project";

const hasCommandModifier = (event: KeyboardEvent) => event.metaKey || event.ctrlKey;

const targetIsInside = (event: KeyboardEvent, selector: string) =>
  event.target instanceof HTMLElement && Boolean(event.target.closest(selector));

const undoRedoActions: Record<string, (project: LocalProject, event: KeyboardEvent) => void> = {
  z: (project, event) => (event.shiftKey ? project.redo() : project.undo()),
  y: (project) => project.redo(),
};

const handleUndoRedo = (event: KeyboardEvent, project: LocalProject) => {
  if (!hasCommandModifier(event) || targetIsInside(event, "[role=dialog], input, textarea")) return;
  const action = undoRedoActions[event.key.toLowerCase()];
  if (!action) return;
  event.preventDefault();
  action(project, event);
};

const isSaveShortcut = (event: KeyboardEvent) =>
  hasCommandModifier(event) && event.key.toLowerCase() === "s";

// Saves a version on Ctrl/Cmd+S, ignoring repeats while a save is still in progress.
const createSaveHandler = (project: LocalProject) => {
  let saving = false;
  return (event: KeyboardEvent) => {
    if (!isSaveShortcut(event) || targetIsInside(event, "[role=dialog]")) return;
    event.preventDefault();
    if (saving) return;
    saving = true;
    void project.checkpoint("Saved with keyboard shortcut").finally(() => {
      saving = false;
    });
  };
};

/**
 * Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl/Cmd+Y and Ctrl/Cmd+S editor shortcuts, scoped to the editor
 * `shell` so an embedding host page keeps its own shortcuts.
 */
export function useKeyboardShortcuts(
  shell: HTMLElement | null,
  project: LocalProject | null,
  mode: EditorMode,
  isHistoryPreview: boolean,
) {
  useEffect(() => {
    if (!shell || !project || isHistoryPreview) return;
    const scope = createEditorScope(shell);
    const handleSave = createSaveHandler(project);
    const undoRedoEnabled = mode === "write";
    const onKeyDown = (event: KeyboardEvent) => {
      if (!scope.owns(event)) return;
      if (undoRedoEnabled) handleUndoRedo(event, project);
      handleSave(event);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      scope.dispose();
    };
  }, [isHistoryPreview, mode, project, shell]);
}
