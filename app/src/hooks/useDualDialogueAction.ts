import { useMemo } from "react";
import type { DualDialogueAction } from "../components/Toolstrip";
import { dualDialogueToggle } from "../lib/dual_dialogue";
import type { ScreenplayParagraph } from "../lib/fdx";
import type { LocalProject } from "../lib/project";

/** Making or breaking dual dialogue for the speech holding the caret in `activeParagraphId`. */
export function useDualDialogueAction(
  project: LocalProject | null,
  paragraphs: ScreenplayParagraph[],
  activeParagraphId: string | null,
): DualDialogueAction {
  return useMemo(() => {
    const toggle = dualDialogueToggle(paragraphs, activeParagraphId);
    if (!project || !toggle) return null;
    return {
      dual: toggle.dual,
      toggle: () => void project.setDualDialogue(toggle.characterId, !toggle.dual),
    };
  }, [project, paragraphs, activeParagraphId]);
}
