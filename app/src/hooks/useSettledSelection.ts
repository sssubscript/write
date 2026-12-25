import { useEffect, useRef } from "react";

/** How long a selection must stay unchanged, with nothing pressed, before it counts as settled. */
export const selectionSettleDelayMs = 600;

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
    const pointers = new Set<number>();
    let shiftHeld = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const busy = () => pointers.size > 0 || shiftHeld;
    const schedule = (delay: number) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!busy()) latest.current();
      }, delay);
    };
    const onSelectionChange = () => {
      if (!busy()) schedule(selectionSettleDelayMs);
    };
    const onPointerDown = (event: PointerEvent) => {
      pointers.add(event.pointerId);
      clearTimeout(timer);
    };
    const onPointerEnd = (event: PointerEvent) => {
      pointers.delete(event.pointerId);
      if (!busy()) schedule(0);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Shift") shiftHeld = true;
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key !== "Shift") return;
      shiftHeld = false;
      if (!busy()) schedule(0);
    };
    const onBlur = () => {
      pointers.clear();
      shiftHeld = false;
    };
    document.addEventListener("selectionchange", onSelectionChange);
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("pointerup", onPointerEnd, true);
    window.addEventListener("pointercancel", onPointerEnd, true);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", onBlur);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("selectionchange", onSelectionChange);
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("pointerup", onPointerEnd, true);
      window.removeEventListener("pointercancel", onPointerEnd, true);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", onBlur);
    };
  }, [enabled]);
}
