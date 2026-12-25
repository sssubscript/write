import { annotationSelectableSelector, closestFromNode } from "./dom_selection";

type Step = { direction: "forward" | "backward"; granularity: string };

const steps: Record<string, Step> = {
  ArrowRight: { direction: "forward", granularity: "character" },
  ArrowLeft: { direction: "backward", granularity: "character" },
  ArrowDown: { direction: "forward", granularity: "line" },
  ArrowUp: { direction: "backward", granularity: "line" },
  End: { direction: "forward", granularity: "lineboundary" },
  Home: { direction: "backward", granularity: "lineboundary" },
};

type ExtendableSelection = Selection & {
  modify?: (alter: string, direction: string, granularity: string) => void;
};

/**
 * Shift+Arrow, Shift+Home and Shift+End extend the selection through the read-only Annotate
 * text, which the browser leaves unselectable by keyboard. A selection that does not start in
 * the script starts at the beginning of its first paragraph. Returns whether the key was used.
 */
export function extendAnnotationSelection(event: React.KeyboardEvent<HTMLElement>) {
  const step = steps[event.key];
  if (!step || !event.shiftKey || event.metaKey) return false;
  const selection = window.getSelection() as ExtendableSelection | null;
  if (!selection?.modify) return false;
  if (!closestFromNode(selection.anchorNode, annotationSelectableSelector)) {
    const first = event.currentTarget.querySelector(annotationSelectableSelector);
    if (!first) return false;
    selection.collapse(first, 0);
  }
  const word = (event.ctrlKey || event.altKey) && step.granularity === "character";
  selection.modify("extend", step.direction, word ? "word" : step.granularity);
  event.preventDefault();
  return true;
}
