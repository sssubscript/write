import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  opensScenesDrawer,
  type ScenesPanel,
  useDrawerDismiss,
  usePanelCollapse,
  withDrawerClosed,
  withLayout,
  withScenesCollapsed,
} from "./usePanelCollapse";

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
  useDrawerDismiss(shell, !panels.scenesCollapsed || !panels.notesCollapsed, panels.closeDrawer);
  return (
    <div
      ref={setShell}
      data-collapsed={String(panels.scenesCollapsed)}
      data-notes-collapsed={String(panels.notesCollapsed)}
    >
      <button className="panel-visibility-button" type="button" onClick={panels.toggleScenes}>
        toggle
      </button>
      <button
        className="panel-visibility-button notes-toggle"
        type="button"
        onClick={panels.toggleNotes}
      >
        notes
      </button>
      <aside className="provenance-panel">
        <span className="notes-body">notes body</span>
      </aside>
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
const notesCollapsed = () =>
  host.querySelector("[data-notes-collapsed]")?.getAttribute("data-notes-collapsed");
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

describe("phone notes drawer", () => {
  it("starts closed at phone width even when an open notes panel was saved", async () => {
    localStorage.setItem(
      storageKey,
      JSON.stringify({ scenesCollapsed: true, notesCollapsed: false }),
    );
    mockViewport(true);
    await render();
    expect(notesCollapsed()).toBe("true");
  });

  it("opening either drawer closes the other, without saving the notes drawer", async () => {
    mockViewport(true);
    await render();
    await openDrawer();
    await click(el(".notes-toggle"));
    expect(notesCollapsed()).toBe("false");
    expect(collapsed()).toBe("true");
    await click(el(".panel-visibility-button"));
    expect(collapsed()).toBe("false");
    expect(notesCollapsed()).toBe("true");
    expect(JSON.parse(localStorage.getItem(storageKey) ?? "null")?.notesCollapsed).toBe(false);
  });

  it("closes on a press outside it, but not inside it, and on Escape", async () => {
    mockViewport(true);
    await render();
    await click(el(".notes-toggle"));
    await press(el(".notes-body"));
    expect(notesCollapsed()).toBe("false");
    await press(el(".page"));
    expect(notesCollapsed()).toBe("true");
    await click(el(".notes-toggle"));
    await escape();
    expect(notesCollapsed()).toBe("true");
  });
});

describe("desktop notes panel", () => {
  it("toggles and saves the notes panel", async () => {
    mockViewport(false);
    await render();
    expect(notesCollapsed()).toBe("false");
    await click(el(".notes-toggle"));
    expect(notesCollapsed()).toBe("true");
    expect(JSON.parse(localStorage.getItem(storageKey) ?? "null")?.notesCollapsed).toBe(true);
    await press(el(".page"));
    expect(notesCollapsed()).toBe("true");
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

describe("scenes panel helpers", () => {
  const desktop: ScenesPanel = { preferred: false, compact: false, drawerCollapsed: true };
  const phone: ScenesPanel = { preferred: false, compact: true, drawerCollapsed: true };

  it("toggles the desktop preference at desktop width and leaves the drawer alone", () => {
    expect(withScenesCollapsed(desktop, true)).toEqual({ ...desktop, preferred: true });
    expect(withScenesCollapsed(desktop, (shown) => !shown)).toEqual({
      ...desktop,
      preferred: true,
    });
    expect(opensScenesDrawer(desktop)).toBe(false);
  });

  it("toggles only the drawer at phone width, never the persisted preference", () => {
    const opened = withScenesCollapsed(phone, (shown) => !shown);
    expect(opened).toEqual({ ...phone, drawerCollapsed: false });
    expect(opensScenesDrawer(phone)).toBe(true);
    expect(opensScenesDrawer(opened)).toBe(false);
    expect(withScenesCollapsed(opened, true)).toEqual(phone);
  });

  it("closes an open phone drawer and otherwise returns the same state", () => {
    const opened = { ...phone, drawerCollapsed: false };
    expect(withDrawerClosed(opened)).toEqual(phone);
    expect(withDrawerClosed(phone)).toBe(phone);
    const desktopShown = { ...desktop, drawerCollapsed: false };
    expect(withDrawerClosed(desktopShown)).toBe(desktopShown);
  });

  it("closes the drawer on a layout change in either direction and keeps the preference", () => {
    const preferred = { ...desktop, preferred: true };
    const narrowed = withLayout(preferred, true);
    expect(narrowed).toEqual({ preferred: true, compact: true, drawerCollapsed: true });
    const widened = withLayout({ ...narrowed, drawerCollapsed: false }, false);
    expect(widened).toEqual({ preferred: true, compact: false, drawerCollapsed: true });
    expect(withLayout(phone, true)).toBe(phone);
    expect(withLayout(desktop, false)).toBe(desktop);
  });
});
