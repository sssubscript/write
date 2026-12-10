import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDrawerDismiss, usePanelCollapse } from "./usePanelCollapse";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const storageKey = "subscript.editor.panel-preferences.v1";

const mockViewport = (compact: boolean) =>
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query) =>
      ({
        matches: compact,
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }) as unknown as MediaQueryList,
  );

function Shell() {
  const panels = usePanelCollapse();
  const [shell, setShell] = useState<HTMLDivElement | null>(null);
  useDrawerDismiss(shell, !panels.scenesCollapsed, panels.closeDrawer);
  return (
    <div ref={setShell} data-collapsed={String(panels.scenesCollapsed)}>
      <button
        className="panel-visibility-button"
        type="button"
        onClick={() => panels.setScenesCollapsed((value) => !value)}
      >
        toggle
      </button>
      <aside className="scene-panel">
        <button type="button" className="scene" onClick={panels.closeDrawer}>
          scene
        </button>
        <span className="drawer-body">body</span>
      </aside>
      <main className="page">page</main>
    </div>
  );
}

let root: Root;
let host: HTMLElement;

const render = () =>
  act(() => {
    root = createRoot(host);
    root.render(<Shell />);
  });
const collapsed = () => host.querySelector("[data-collapsed]")?.getAttribute("data-collapsed");
const el = (selector: string) => host.querySelector(selector) as HTMLElement;
const press = (target: Element) =>
  act(() => {
    target.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  });
const click = (target: HTMLElement) =>
  act(() => {
    target.click();
  });
const escape = () =>
  act(() => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
const openDrawer = async () => {
  await click(el(".panel-visibility-button"));
  expect(collapsed()).toBe("false");
};

beforeEach(() => {
  localStorage.clear();
  host = document.createElement("div");
  document.body.append(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

describe("phone scenes drawer", () => {
  it("starts closed at phone width even when an open panel was saved", async () => {
    localStorage.setItem(
      storageKey,
      JSON.stringify({ scenesCollapsed: false, notesCollapsed: true }),
    );
    mockViewport(true);
    await render();
    expect(collapsed()).toBe("true");
    expect(JSON.parse(localStorage.getItem(storageKey) ?? "null")).toEqual({
      scenesCollapsed: false,
      notesCollapsed: true,
    });
  });

  it("does not save the drawer being opened at phone width", async () => {
    localStorage.setItem(
      storageKey,
      JSON.stringify({ scenesCollapsed: true, notesCollapsed: false }),
    );
    mockViewport(true);
    await render();
    await openDrawer();
    expect(JSON.parse(localStorage.getItem(storageKey) ?? "null")?.scenesCollapsed).toBe(true);
  });

  it("closes after picking a scene", async () => {
    mockViewport(true);
    await render();
    await openDrawer();
    await click(el(".scene"));
    expect(collapsed()).toBe("true");
  });

  it("closes on a press outside the drawer but not inside it or on its toggle", async () => {
    mockViewport(true);
    await render();
    await openDrawer();
    await press(el(".drawer-body"));
    await press(el(".panel-visibility-button"));
    expect(collapsed()).toBe("false");
    await press(el(".page"));
    expect(collapsed()).toBe("true");
  });

  it("closes on Escape", async () => {
    mockViewport(true);
    await render();
    await openDrawer();
    await escape();
    expect(collapsed()).toBe("true");
  });
});

describe("desktop scenes panel", () => {
  it("keeps the saved open panel and ignores scene picks, outside presses, and Escape", async () => {
    mockViewport(false);
    await render();
    expect(collapsed()).toBe("false");
    await click(el(".scene"));
    await press(el(".page"));
    await escape();
    expect(collapsed()).toBe("false");
  });
});
