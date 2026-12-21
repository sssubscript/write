import { useEffect, useRef, useState } from "react";
import type { ScreenplayParagraph } from "../lib/fdx";
import type { LocalProject } from "../lib/project";
import { sceneLabel } from "../lib/scene_label";

type PendingMove = { sceneId: string; index: number };

const sceneButton = (sceneId: string) =>
  document.querySelector<HTMLButtonElement>(
    `.scene-list button[data-scene-id="${CSS.escape(sceneId)}"]`,
  );

/** Where Alt+ArrowUp/Down moves a scene: the scene to land before, or undefined at the edge. */
const keyboardMoveTarget = (scenes: ScreenplayParagraph[], index: number, step: -1 | 1) => {
  if (step === -1) return index > 0 ? scenes[index - 1].id : undefined;
  return index < scenes.length - 1 ? (scenes[index + 2]?.id ?? null) : undefined;
};

/** Whether the list now shows the pending scene at the position it was moved to. */
const hasLanded = (
  pending: PendingMove | null,
  scenes: ScreenplayParagraph[],
): pending is PendingMove =>
  pending !== null && scenes[pending.index]?.id === pending.sceneId;

/** Refocus only when focus is lost or still in the list, never stealing it from elsewhere. */
const canRefocusSceneList = () => {
  const focused = document.activeElement;
  return !focused || focused === document.body || focused.closest(".scene-list") !== null;
};

const edgeAnnouncement = (scene: ScreenplayParagraph, index: number, step: -1 | 1) =>
  `${sceneLabel(scene, index)} is already ${step === -1 ? "first" : "last"}.`;

const movedAnnouncement = (
  scene: ScreenplayParagraph,
  index: number,
  step: -1 | 1,
  total: number,
) => `Moved ${sceneLabel(scene, index)} to position ${index + step + 1} of ${total}.`;

/** Alt+ArrowUp/Down reordering of a focused scene, announced through a live region. */
export function useSceneKeyboardMove(project: LocalProject | null, scenes: ScreenplayParagraph[]) {
  const [announcement, setAnnouncement] = useState("");
  // The scene being moved and the position it lands at, to refocus it once the list shows it there.
  const pendingMove = useRef<PendingMove | null>(null);

  // Moving a scene re-renders the list, which can drop focus from the moved button.
  useEffect(() => {
    const pending = pendingMove.current;
    if (!hasLanded(pending, scenes)) return;
    pendingMove.current = null;
    if (canRefocusSceneList()) sceneButton(pending.sceneId)?.focus();
  }, [scenes]);

  const move = async (scene: ScreenplayParagraph, index: number, step: -1 | 1) => {
    const beforeSceneId = keyboardMoveTarget(scenes, index, step);
    if (beforeSceneId === undefined) {
      setAnnouncement(edgeAnnouncement(scene, index, step));
      return;
    }
    if (!project) return;
    // Set before moving: the list can re-render with the new order before the move resolves.
    pendingMove.current = { sceneId: scene.id, index: index + step };
    if (await project.moveScene(scene.id, beforeSceneId)) {
      setAnnouncement(movedAnnouncement(scene, index, step, scenes.length));
    } else {
      pendingMove.current = null;
    }
  };

  return { announcement, move };
}
