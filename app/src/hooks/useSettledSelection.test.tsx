import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { selectionSettleDelayMs, useSettledSelection } from "./useSettledSelection";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Probe({ enabled, onSettle }: { enabled: boolean; onSettle: () => void }) {
  useSettledSelection(enabled, onSettle);
  return null;
}

const changeSelection = () => document.dispatchEvent(new Event("selectionchange"));
const pointer = (type: string, pointerId = 1) =>
  window.dispatchEvent(Object.assign(new Event(type), { pointerId }));
const key = (type: string, name: string) =>
  window.dispatchEvent(new KeyboardEvent(type, { key: name }));

describe("useSettledSelection", () => {
  let root: Root;
  const onSettle = vi.fn();
  const render = (enabled: boolean) =>
    act(() => root.render(<Probe enabled={enabled} onSettle={onSettle} />));

  beforeEach(() => {
    vi.useFakeTimers();
    onSettle.mockReset();
    root = createRoot(document.createElement("div"));
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
  });

  it("settles once a selection stops changing", () => {
    render(true);
    changeSelection();
    vi.advanceTimersByTime(selectionSettleDelayMs - 1);
    changeSelection();
    vi.advanceTimersByTime(selectionSettleDelayMs - 1);
    expect(onSettle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onSettle).toHaveBeenCalledTimes(1);
  });

  it("waits for every pointer to lift, then settles at once", () => {
    render(true);
    pointer("pointerdown", 1);
    pointer("pointerdown", 2);
    changeSelection();
    vi.advanceTimersByTime(selectionSettleDelayMs * 2);
    pointer("pointerup", 1);
    vi.advanceTimersByTime(selectionSettleDelayMs * 2);
    expect(onSettle).not.toHaveBeenCalled();
    pointer("pointercancel", 2);
    vi.advanceTimersByTime(0);
    expect(onSettle).toHaveBeenCalledTimes(1);
  });

  it("waits while Shift is held for a keyboard selection", () => {
    render(true);
    key("keydown", "Shift");
    changeSelection();
    key("keyup", "ArrowRight");
    vi.advanceTimersByTime(selectionSettleDelayMs * 2);
    expect(onSettle).not.toHaveBeenCalled();
    key("keyup", "Shift");
    vi.advanceTimersByTime(0);
    expect(onSettle).toHaveBeenCalledTimes(1);
  });

  it("does not settle if a press starts before the timer fires", () => {
    render(true);
    changeSelection();
    pointer("pointerdown");
    vi.advanceTimersByTime(selectionSettleDelayMs * 2);
    expect(onSettle).not.toHaveBeenCalled();
  });

  it("forgets presses when the window loses focus", () => {
    render(true);
    pointer("pointerdown");
    key("keydown", "Shift");
    window.dispatchEvent(new Event("blur"));
    changeSelection();
    vi.advanceTimersByTime(selectionSettleDelayMs);
    expect(onSettle).toHaveBeenCalledTimes(1);
  });

  it("ignores selections while disabled and stops listening when disabled", () => {
    render(false);
    changeSelection();
    vi.advanceTimersByTime(selectionSettleDelayMs);
    render(true);
    changeSelection();
    render(false);
    vi.advanceTimersByTime(selectionSettleDelayMs);
    changeSelection();
    vi.advanceTimersByTime(selectionSettleDelayMs);
    expect(onSettle).not.toHaveBeenCalled();
  });
});
