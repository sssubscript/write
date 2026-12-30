import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ScreenplayParagraph } from "../lib/fdx";
import type { LocalProject } from "../lib/project";
import { SceneList } from "./SceneList";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const initialScenes: ScreenplayParagraph[] = [
  { id: "kitchen", type: "scene-heading", text: "INT. KITCHEN" },
  { id: "garden", type: "scene-heading", text: "EXT. GARDEN" },
  { id: "street", type: "scene-heading", text: "  " },
];

/** Moves a scene before another (or to the end for null), like LocalProject.moveScene. */
const reorder = (scenes: ScreenplayParagraph[], sceneId: string, beforeSceneId: string | null) => {
  const moved = scenes.find((scene) => scene.id === sceneId);
  if (!moved) return scenes;
  const rest = scenes.filter((scene) => scene.id !== sceneId);
  const at = beforeSceneId === null ? rest.length : rest.findIndex((s) => s.id === beforeSceneId);
  return [...rest.slice(0, at), moved, ...rest.slice(at)];
};

let root: Root;
let container: HTMLDivElement;
let resolveMove: ((moved: boolean) => void) | null;
let moveScene: ReturnType<typeof vi.fn>;

// The scene list as App shows it: moving a scene updates the scenes it is given.
function Harness({
  hasProject,
  isHistoryPreview,
  rejectMoves,
}: {
  hasProject: boolean;
  isHistoryPreview: boolean;
  rejectMoves: boolean;
}) {
  const [scenes, setScenes] = useState(initialScenes);
  moveScene = vi.fn(
    (sceneId: string, beforeSceneId: string | null) =>
      new Promise<boolean>((resolve) => {
        resolveMove = (moved) => {
          if (moved && !rejectMoves)
            setScenes((current) => reorder(current, sceneId, beforeSceneId));
          resolve(moved && !rejectMoves);
        };
      }),
  );
  const project = hasProject ? ({ moveScene } as unknown as LocalProject) : null;
  return <SceneList project={project} scenes={scenes} isHistoryPreview={isHistoryPreview} />;
}

const render = ({ hasProject = true, isHistoryPreview = false, rejectMoves = false } = {}) =>
  act(() =>
    root.render(
      <Harness
        hasProject={hasProject}
        isHistoryPreview={isHistoryPreview}
        rejectMoves={rejectMoves}
      />,
    ),
  );

const button = (sceneId: string) =>
  container.querySelector<HTMLButtonElement>(
    `button[data-scene-id="${sceneId}"]`,
  ) as HTMLButtonElement;

const order = () =>
  [...container.querySelectorAll<HTMLButtonElement>("button[data-scene-id]")].map(
    (item) => item.dataset.sceneId,
  );

const announcement = () => container.querySelector('[role="status"]')?.textContent;

const press = (sceneId: string, key: string, altKey = true) => {
  const event = new KeyboardEvent("keydown", { key, altKey, bubbles: true, cancelable: true });
  act(() => {
    button(sceneId).focus();
    button(sceneId).dispatchEvent(event);
  });
  return event;
};

const finishMove = (moved = true) => act(async () => resolveMove?.(moved));

beforeEach(() => {
  // jsdom has no CSS.escape; the scene ids here need no escaping.
  vi.stubGlobal("CSS", { escape: (value: string) => value });
  resolveMove = null;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe("SceneList keyboard reordering", () => {
  it("moves a scene up with Alt+ArrowUp and announces its new position", async () => {
    render();
    const event = press("garden", "ArrowUp");
    expect(event.defaultPrevented).toBe(true);
    expect(moveScene).toHaveBeenCalledWith("garden", "kitchen");

    await finishMove();
    expect(order()).toEqual(["garden", "kitchen", "street"]);
    expect(announcement()).toBe("Moved EXT. GARDEN to position 1 of 3.");
    expect(document.activeElement).toBe(button("garden"));
  });

  it("moves a scene down with Alt+ArrowDown, landing before the scene after next", async () => {
    render();
    press("kitchen", "ArrowDown");
    expect(moveScene).toHaveBeenCalledWith("kitchen", "street");

    await finishMove();
    expect(order()).toEqual(["garden", "kitchen", "street"]);
    expect(announcement()).toBe("Moved INT. KITCHEN to position 2 of 3.");
  });

  it("moves the second-to-last scene to the end", async () => {
    render();
    press("garden", "ArrowDown");
    expect(moveScene).toHaveBeenCalledWith("garden", null);

    await finishMove();
    expect(order()).toEqual(["kitchen", "street", "garden"]);
    expect(announcement()).toBe("Moved EXT. GARDEN to position 3 of 3.");
  });

  it("refocuses the moved scene when the re-render dropped focus", async () => {
    render();
    press("garden", "ArrowUp");
    act(() => button("garden").blur());
    expect(document.activeElement).toBe(document.body);

    await finishMove();
    expect(document.activeElement).toBe(button("garden"));
  });

  it("leaves focus alone when it moved outside the list before the move landed", async () => {
    render();
    const outside = document.createElement("input");
    document.body.append(outside);
    press("garden", "ArrowUp");
    act(() => outside.focus());

    await finishMove();
    expect(order()).toEqual(["garden", "kitchen", "street"]);
    expect(document.activeElement).toBe(outside);
  });

  it("announces that the first scene is already first", () => {
    render();
    press("kitchen", "ArrowUp");
    expect(moveScene).not.toHaveBeenCalled();
    expect(announcement()).toBe("INT. KITCHEN is already first.");
  });

  it("announces that the last scene is already last, naming an untitled scene", () => {
    render();
    press("street", "ArrowDown");
    expect(moveScene).not.toHaveBeenCalled();
    expect(announcement()).toBe("Untitled scene is already last.");
  });

  it("does nothing without a project", () => {
    render({ hasProject: false });
    const event = press("garden", "ArrowUp");
    expect(event.defaultPrevented).toBe(true);
    expect(moveScene).not.toHaveBeenCalled();
    expect(announcement()).toBe("");
  });

  it("announces nothing when the project declines the move", async () => {
    render({ rejectMoves: true });
    press("garden", "ArrowUp");
    expect(moveScene).toHaveBeenCalledWith("garden", "kitchen");

    await finishMove();
    expect(order()).toEqual(["kitchen", "garden", "street"]);
    expect(announcement()).toBe("");
  });

  it("ignores arrow keys pressed without Alt", () => {
    render();
    const event = press("garden", "ArrowUp", false);
    expect(event.defaultPrevented).toBe(false);
    expect(moveScene).not.toHaveBeenCalled();
  });

  it("ignores Alt with keys other than ArrowUp and ArrowDown", () => {
    render();
    const event = press("garden", "ArrowLeft");
    expect(event.defaultPrevented).toBe(false);
    expect(moveScene).not.toHaveBeenCalled();
  });

  it("ignores Alt+Arrow keys while previewing history", () => {
    render({ isHistoryPreview: true });
    const event = press("garden", "ArrowUp");
    expect(event.defaultPrevented).toBe(false);
    expect(moveScene).not.toHaveBeenCalled();
    expect(announcement()).toBe("");
  });
});

describe("SceneList scene numbers", () => {
  const numbers = (scenes: ScreenplayParagraph[]) => {
    act(() => root.render(<SceneList project={null} scenes={scenes} isHistoryPreview={false} />));
    return [...container.querySelectorAll("button[data-scene-id] > span")].map(
      (span) => span.textContent,
    );
  };

  it("numbers scenes by position in a script without imported numbers", () => {
    expect(numbers(initialScenes)).toEqual(["01", "02", "03"]);
  });

  it("shows imported numbers and leaves scenes added in Write unnumbered", () => {
    expect(
      numbers([
        { id: "a", type: "scene-heading", text: "INT. DEPOT", sceneNumber: "12" },
        { id: "new", type: "scene-heading", text: "INT. NEW" },
        { id: "b", type: "scene-heading", text: "INT. STATION", sceneNumber: "12A" },
      ]),
    ).toEqual(["12", "", "12A"]);
  });
});

describe("SceneList scene details", () => {
  it("shows a scene's Final Draft title and summary under its heading", () => {
    act(() =>
      root.render(
        <SceneList
          project={null}
          isHistoryPreview={false}
          scenes={[
            {
              id: "station",
              type: "scene-heading",
              text: "INT. STATION - NIGHT",
              sceneTitle: "Arrival",
              sceneSummary: "Maya reaches the station.",
            },
            { id: "yard", type: "scene-heading", text: "EXT. YARD" },
          ]}
        />,
      ),
    );

    expect(button("station").querySelector(".scene-list-title")?.textContent).toBe("Arrival");
    expect(button("station").querySelector(".scene-list-summary")?.textContent).toBe(
      "Maya reaches the station.",
    );
    expect(button("yard").querySelector(".scene-list-title, .scene-list-summary")).toBeNull();
  });
});
