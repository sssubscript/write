import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectSnapshot } from "../lib/project";
import { type DualDialogueAction, Toolstrip } from "./Toolstrip";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

function renderToolstrip(dualDialogue: DualDialogueAction, isHistoryPreview = false) {
  const snapshot = {
    canUndo: false,
    canRedo: false,
    checkpoints: [],
  } as unknown as ProjectSnapshot;
  act(() =>
    root.render(
      <Toolstrip
        project={null}
        snapshot={snapshot}
        portalRoot={null}
        mode="write"
        setMode={() => {}}
        isHistoryPreview={isHistoryPreview}
        previewCommit={null}
        onExitPreview={() => {}}
        singlePageMode={false}
        onToggleSinglePage={() => {}}
        onInsertElement={() => {}}
        showAnnotations={false}
        onToggleAnnotations={() => {}}
        dualDialogue={dualDialogue}
        tool="highlight"
        setTool={() => {}}
      />,
    ),
  );
  const button = [...container.querySelectorAll("button")].find(
    (candidate) => candidate.textContent === "Dual dialogue",
  );
  if (!button) throw new Error("dual-dialogue button not rendered");
  return button;
}

describe("Toolstrip dual-dialogue button", () => {
  it("keeps the caret in the script when pressed", () => {
    const button = renderToolstrip({ dual: false, toggle: vi.fn() });
    const event = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    act(() => {
      button.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
  });

  it("toggles the speech holding the caret when clicked", () => {
    const toggle = vi.fn();
    const button = renderToolstrip({ dual: false, toggle });
    expect(button.getAttribute("aria-pressed")).toBe("false");
    act(() => button.click());
    expect(toggle).toHaveBeenCalledTimes(1);
  });

  it("shows as pressed when the speech is already dual", () => {
    const button = renderToolstrip({ dual: true, toggle: vi.fn() });
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(button.classList.contains("is-active")).toBe(true);
  });

  it("is disabled without an action or during a history preview", () => {
    expect(renderToolstrip(null).disabled).toBe(true);
    expect(renderToolstrip({ dual: false, toggle: vi.fn() }, true).disabled).toBe(true);
  });
});
