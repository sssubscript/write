import { useCallback, useSyncExternalStore } from "react";

/** Phone widths, where the side panels become drawers and the top bar drops buttons. */
export const compactLayoutQuery = "(max-width: 760px)";
/** Narrow phones, where Share draft leaves the top bar. */
export const narrowPhoneQuery = "(max-width: 420px)";

/** Whether the window currently matches a CSS media query, updating as it changes. */
export function useMediaQuery(query: string) {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}
