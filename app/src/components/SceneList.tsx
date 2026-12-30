import { useId } from "react";
import { useSceneDrag } from "../hooks/useSceneDrag";
import { useSceneKeyboardMove } from "../hooks/useSceneKeyboardMove";
import type { ScreenplayParagraph } from "../lib/fdx";
import type { LocalProject } from "../lib/project";
import { sceneLabel, sceneListNumber } from "../lib/scene_label";

const scrollToParagraph = (paragraphId: string) =>
  document
    .getElementById(`paragraph-${paragraphId}`)
    ?.scrollIntoView({ behavior: "smooth", block: "center" });

const DropIndicator = () => <span className="scene-drop-indicator" aria-hidden="true" />;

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
  const numbered = scenes.some((scene) => scene.sceneNumber);

  return (
    <nav
      className={numbered ? "scene-list scene-list--numbered" : "scene-list"}
      aria-label="Scenes"
    >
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
            <span>{sceneListNumber(scene, index, numbered)}</span>
            {sceneLabel(scene, index)}
            {scene.sceneTitle && <small className="scene-list-title">{scene.sceneTitle}</small>}
            {scene.sceneSummary && (
              <small className="scene-list-summary">{scene.sceneSummary}</small>
            )}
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
