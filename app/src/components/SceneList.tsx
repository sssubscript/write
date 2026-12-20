import { useEffect, useId, useRef, useState } from "react";
import type { ScreenplayParagraph } from "../lib/fdx";
import type { LocalProject } from "../lib/project";

const sceneLabel = (paragraph: ScreenplayParagraph, index: number) =>
  paragraph.type === "scene-heading"
    ? paragraph.text.trim() || "Untitled scene"
    : `Scene ${index + 1}`;

const scrollToParagraph = (paragraphId: string) =>
  document
    .getElementById(`paragraph-${paragraphId}`)
    ?.scrollIntoView({ behavior: "smooth", block: "center" });

const sceneButton = (sceneId: string) =>
  document.querySelector<HTMLButtonElement>(
    `.scene-list button[data-scene-id="${CSS.escape(sceneId)}"]`,
  );

/** Where Alt+ArrowUp/Down moves a scene: the scene to land before, or undefined at the edge. */
const keyboardMoveTarget = (scenes: ScreenplayParagraph[], index: number, step: -1 | 1) => {
  if (step === -1) return index > 0 ? scenes[index - 1].id : undefined;
  return index < scenes.length - 1 ? (scenes[index + 2]?.id ?? null) : undefined;
};

/** Alt+ArrowUp/Down reordering of a focused scene, announced through a live region. */
function useSceneKeyboardMove(project: LocalProject | null, scenes: ScreenplayParagraph[]) {
  const [announcement, setAnnouncement] = useState("");
  // The scene being moved and the position it lands at, to refocus it once the list shows it there.
  const pendingMove = useRef<{ sceneId: string; index: number } | null>(null);

  // Moving a scene re-renders the list, which can drop focus from the moved button.
  useEffect(() => {
    const pending = pendingMove.current;
    if (!pending || scenes[pending.index]?.id !== pending.sceneId) return;
    pendingMove.current = null;
    const focused = document.activeElement;
    if (focused && focused !== document.body && !focused.closest(".scene-list")) return;
    sceneButton(pending.sceneId)?.focus();
  }, [scenes]);

  const move = async (scene: ScreenplayParagraph, index: number, step: -1 | 1) => {
    const beforeSceneId = keyboardMoveTarget(scenes, index, step);
    if (beforeSceneId === undefined) {
      setAnnouncement(`${sceneLabel(scene, index)} is already ${step === -1 ? "first" : "last"}.`);
      return;
    }
    if (!project) return;
    // Set before moving: the list can re-render with the new order before the move resolves.
    pendingMove.current = { sceneId: scene.id, index: index + step };
    if (!(await project.moveScene(scene.id, beforeSceneId))) {
      pendingMove.current = null;
      return;
    }
    setAnnouncement(
      `Moved ${sceneLabel(scene, index)} to position ${index + step + 1} of ${scenes.length}.`,
    );
  };

  return { announcement, move };
}

const DropIndicator = () => <span className="scene-drop-indicator" aria-hidden="true" />;

/** Drag-to-reorder state for the scene list; Escape cancels a drag in progress. */
function useSceneDrag(project: LocalProject | null, scenes: ScreenplayParagraph[]) {
  const [draggedSceneId, setDraggedSceneId] = useState<string | null>(null);
  const [dropBeforeSceneId, setDropBeforeSceneId] = useState<string | null>(null);

  const cancel = () => {
    setDraggedSceneId(null);
    setDropBeforeSceneId(null);
  };

  useEffect(() => {
    if (!draggedSceneId) return;
    const cancelSceneDrag = (event: KeyboardEvent) => {
      if (event.key === "Escape") cancel();
    };
    window.addEventListener("keydown", cancelSceneDrag);
    return () => window.removeEventListener("keydown", cancelSceneDrag);
  }, [draggedSceneId]);

  const start = (scene: ScreenplayParagraph, event: React.DragEvent<HTMLButtonElement>) => {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", scene.id);
    setDraggedSceneId(scene.id);
    setDropBeforeSceneId(scene.id);
  };

  const preview = (scene: ScreenplayParagraph, event: React.DragEvent<HTMLButtonElement>) => {
    if (!draggedSceneId) return;
    event.preventDefault();
    const index = scenes.findIndex((item) => item.id === scene.id);
    const bounds = event.currentTarget.getBoundingClientRect();
    const dropsBefore = event.clientY < bounds.top + bounds.height / 2;
    setDropBeforeSceneId(dropsBefore ? scene.id : (scenes[index + 1]?.id ?? null));
  };

  const complete = async () => {
    if (project && draggedSceneId) await project.moveScene(draggedSceneId, dropBeforeSceneId);
    cancel();
  };

  const showsIndicatorBefore = (sceneId: string | null) =>
    Boolean(draggedSceneId) && dropBeforeSceneId === sceneId && draggedSceneId !== sceneId;

  return { draggedSceneId, start, preview, complete, cancel, showsIndicatorBefore };
}

export function SceneList({
  project,
  scenes,
  isHistoryPreview,
  onPick,
}: {
  project: LocalProject | null;
  scenes: ScreenplayParagraph[];
  isHistoryPreview: boolean;
  onPick?: (sceneId: string) => void;
}) {
  const drag = useSceneDrag(project, scenes);
  const keyboardMove = useSceneKeyboardMove(project, scenes);
  const instructionsId = useId();

  return (
    <nav className="scene-list" aria-label="Scenes">
      {scenes.map((scene, index) => (
        <div className="scene-list-item" key={scene.id}>
          {drag.showsIndicatorBefore(scene.id) && <DropIndicator />}
          <button
            className={drag.draggedSceneId === scene.id ? "is-dragging" : ""}
            type="button"
            data-scene-id={scene.id}
            aria-describedby={isHistoryPreview ? undefined : instructionsId}
            draggable={!isHistoryPreview}
            onDragStart={(event) => drag.start(scene, event)}
            onDragOver={(event) => drag.preview(scene, event)}
            onDrop={drag.complete}
            onDragEnd={drag.cancel}
            onKeyDown={(event) => {
              if (isHistoryPreview || !event.altKey) return;
              if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
              event.preventDefault();
              void keyboardMove.move(scene, index, event.key === "ArrowUp" ? -1 : 1);
            }}
            onClick={() => {
              scrollToParagraph(scene.id);
              onPick?.(scene.id);
            }}
          >
            <span>{String(index + 1).padStart(2, "0")}</span>
            {sceneLabel(scene, index)}
          </button>
        </div>
      ))}
      {drag.showsIndicatorBefore(null) && <DropIndicator />}
      <p id={instructionsId} className="visually-hidden">
        Press Enter to edit at this scene. Press Alt+Up Arrow or Alt+Down Arrow to move it, or drag
        it.
      </p>
      <p className="visually-hidden" role="status" aria-live="polite">
        {keyboardMove.announcement}
      </p>
    </nav>
  );
}
