import { useEffect, useState } from "react";
import type { ScreenplayParagraph } from "../lib/fdx";
import type { LocalProject } from "../lib/project";

/** Drag-to-reorder state for the scene list; Escape cancels a drag in progress. */
export function useSceneDrag(project: LocalProject | null, scenes: ScreenplayParagraph[]) {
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
