import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useMediaQuery } from "./useMediaQuery";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Listener = () => void;

/** A controllable stand-in for the lists `window.matchMedia` returns, one per query. */
function fakeMatchMedia(initial: Record<string, boolean>) {
  const state = { ...initial };
  const listeners = new Map<string, Set<Listener>>();
  const addEventListener = vi.fn((query: string, _type: string, listener: Listener) => {
    if (!listeners.has(query)) listeners.set(query, new Set());
    listeners.get(query)?.add(listener);
  });
  const removeEventListener = vi.fn((query: string, _type: string, listener: Listener) => {
    listeners.get(query)?.delete(listener);
  });
  const matchMedia = vi.fn(
    (query: string) =>
      ({
        get matches() {
          return state[query] ?? false;
        },
        media: query,
        addEventListener: (type: string, listener: Listener) =>
          addEventListener(query, type, listener),
        removeEventListener: (type: string, listener: Listener) =>
          removeEventListener(query, type, listener),
      }) as unknown as MediaQueryList,
  );
  const set = (query: string, matches: boolean) => {
    state[query] = matches;
    for (const listener of [...(listeners.get(query) ?? [])]) listener();
  };
  const count = (query: string) => listeners.get(query)?.size ?? 0;
  return { matchMedia, addEventListener, removeEventListener, set, count };
}

function Probe({ query }: { query: string }) {
  return <span>{String(useMediaQuery(query))}</span>;
}

describe("useMediaQuery", () => {
  let container: HTMLDivElement;
  let root: Root;
  let media: ReturnType<typeof fakeMatchMedia>;

  beforeEach(() => {
    media = fakeMatchMedia({ "(a)": true, "(b)": false });
    vi.spyOn(window, "matchMedia").mockImplementation(media.matchMedia);
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  const render = (query: string) => act(() => root.render(<Probe query={query} />));

  it("renders the non-matching value on the server", () => {
    expect(renderToString(<Probe query="(a)" />)).toBe("<span>false</span>");
  });

  it("starts from the current matchMedia result", () => {
    render("(a)");
    expect(container.textContent).toBe("true");

    render("(b)");
    expect(container.textContent).toBe("false");
  });

  it("updates when the media query list reports a change", () => {
    render("(b)");
    expect(container.textContent).toBe("false");

    act(() => media.set("(b)", true));
    expect(container.textContent).toBe("true");

    act(() => media.set("(b)", false));
    expect(container.textContent).toBe("false");
  });

  it("removes its change listener when the query changes", () => {
    render("(a)");
    expect(media.count("(a)")).toBe(1);
    const [, , handler] = media.addEventListener.mock.calls[0];

    render("(b)");
    expect(media.removeEventListener).toHaveBeenCalledWith("(a)", "change", handler);
    expect(media.count("(a)")).toBe(0);
    expect(media.count("(b)")).toBe(1);
  });

  it("removes its change listener on unmount", () => {
    render("(b)");
    const [, , handler] = media.addEventListener.mock.calls[0];

    act(() => root.unmount());
    expect(media.removeEventListener).toHaveBeenCalledWith("(b)", "change", handler);
    expect(media.count("(b)")).toBe(0);
    root = createRoot(container);
  });
});
