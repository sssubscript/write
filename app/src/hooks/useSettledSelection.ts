import { useEffect, useRef } from "react";

/** How long a selection must stay unchanged, with nothing pressed, before it counts as settled. */
export const selectionSettleDelayMs = 600;

type Listener = [EventTarget, string, (event: Event) => void, boolean];

/**
 * Tracks the pointers (mouse, pen or touch) that are down and whether Shift is held, and calls
 * `onSettle` once the document selection stops changing while none of them is pressed.
 */
class SelectionSettleWatcher {
  private readonly pointers = new Set<number>();
  private shiftHeld = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly onSettle: () => void;

  constructor(onSettle: () => void) {
    this.onSettle = onSettle;
  }

  private busy() {
    return this.pointers.size > 0 || this.shiftHeld;
  }

  private schedule(delay: number) {
    if (this.busy()) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.settle(), delay);
  }

  private settle() {
    if (!this.busy()) this.onSettle();
  }

  private selectionChanged() {
    this.schedule(selectionSettleDelayMs);
  }

  private pointerDown(event: Event) {
    this.pointers.add((event as PointerEvent).pointerId);
    clearTimeout(this.timer);
  }

  private pointerEnded(event: Event) {
    this.pointers.delete((event as PointerEvent).pointerId);
    this.schedule(0);
  }

  private keyDown(event: Event) {
    if ((event as KeyboardEvent).key === "Shift") this.shiftHeld = true;
  }

  private keyUp(event: Event) {
    if ((event as KeyboardEvent).key !== "Shift") return;
    this.shiftHeld = false;
    this.schedule(0);
  }

  private blurred() {
    this.pointers.clear();
    this.shiftHeld = false;
  }

  /** Starts listening and returns the function that stops it. */
  listen() {
    const listeners: Listener[] = [
      [document, "selectionchange", () => this.selectionChanged(), false],
      [window, "pointerdown", (event) => this.pointerDown(event), true],
      [window, "pointerup", (event) => this.pointerEnded(event), true],
      [window, "pointercancel", (event) => this.pointerEnded(event), true],
      [window, "keydown", (event) => this.keyDown(event), true],
      [window, "keyup", (event) => this.keyUp(event), true],
      [window, "blur", () => this.blurred(), false],
    ];
    for (const [target, type, handler, capture] of listeners) {
      target.addEventListener(type, handler, capture);
    }
    return () => {
      clearTimeout(this.timer);
      for (const [target, type, handler, capture] of listeners) {
        target.removeEventListener(type, handler, capture);
      }
    };
  }
}

/**
 * Calls `onSettle` once the document selection stops changing while no pointer (mouse, pen or
 * touch) is down and Shift is not held, so selections made by touch handles or the keyboard are
 * noticed as well as mouse drags.
 */
export function useSettledSelection(enabled: boolean, onSettle: () => void) {
  const latest = useRef(onSettle);
  latest.current = onSettle;

  useEffect(() => {
    if (!enabled) return;
    return new SelectionSettleWatcher(() => latest.current()).listen();
  }, [enabled]);
}
