import { useEffect, useState } from "react";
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
  onPick?: () => void;
}) {
  const drag = useSceneDrag(project, scenes);

  return (
    <nav className="scene-list" aria-label="Scenes">
      {scenes.map((scene, index) => (
        <div className="scene-list-item" key={scene.id}>
          {drag.showsIndicatorBefore(scene.id) && <DropIndicator />}
          <button
            className={drag.draggedSceneId === scene.id ? "is-dragging" : ""}
            type="button"
            draggable={!isHistoryPreview}
            onDragStart={(event) => drag.start(scene, event)}
            onDragOver={(event) => drag.preview(scene, event)}
            onDrop={drag.complete}
            onDragEnd={drag.cancel}
            onClick={() => {
              scrollToParagraph(scene.id);
              onPick?.();
            }}
          >
            <span>{String(index + 1).padStart(2, "0")}</span>
            {sceneLabel(scene, index)}
          </button>
        </div>
      ))}
      {drag.showsIndicatorBefore(null) && <DropIndicator />}
    </nav>
  );
}
