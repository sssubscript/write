import { useCallback, useEffect, useState } from "react";
import { loadPanelPreferences, savePanelPreferences } from "../lib/panel_preferences";

const compactLayoutQuery = "(max-width: 760px)";

const isCompactLayout = () =>
  typeof window !== "undefined" && window.matchMedia(compactLayoutQuery).matches;

const initialPanelPreferences = () => loadPanelPreferences(isCompactLayout());

/**
 * Collapsed state of the left (scenes) and right (notes) panels, persisted across visits.
 * At phone width the scenes panel is a drawer: it always starts closed, and `closeDrawer`
 * closes it after navigation.
 */
export function usePanelCollapse() {
  const [scenesCollapsed, setScenesCollapsed] = useState(
    () => isCompactLayout() || initialPanelPreferences().scenesCollapsed,
  );
  const [notesCollapsed, setNotesCollapsed] = useState(
    () => initialPanelPreferences().notesCollapsed,
  );

  useEffect(() => {
    const compactLayout = window.matchMedia(compactLayoutQuery);
    const collapseDrawer = (event: MediaQueryListEvent) => {
      if (event.matches) setScenesCollapsed(true);
    };
    compactLayout.addEventListener("change", collapseDrawer);
    return () => compactLayout.removeEventListener("change", collapseDrawer);
  }, []);

  useEffect(() => {
    // The phone drawer's open state is never saved, so a phone reload starts with it closed
    // and a desktop's saved left-panel choice survives a visit at phone width.
    const savedScenesCollapsed = isCompactLayout()
      ? loadPanelPreferences(false).scenesCollapsed
      : scenesCollapsed;
    savePanelPreferences({ scenesCollapsed: savedScenesCollapsed, notesCollapsed });
  }, [notesCollapsed, scenesCollapsed]);

  const closeDrawer = useCallback(() => {
    if (isCompactLayout()) setScenesCollapsed(true);
  }, []);

  return { scenesCollapsed, setScenesCollapsed, notesCollapsed, setNotesCollapsed, closeDrawer };
}

/**
 * Closes the phone scenes drawer on Escape or on a pointer press outside the drawer and its
 * toggle button, while the drawer is open.
 */
export function useDrawerDismiss(
  shell: HTMLElement | null,
  open: boolean,
  closeDrawer: () => void,
) {
  useEffect(() => {
    if (!shell || !open) return;
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) closeDrawer();
    };
    const dismissOutside = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element) || !shell.contains(target)) return;
      if (target.closest(".scene-panel, .panel-visibility-button")) return;
      closeDrawer();
    };
    document.addEventListener("keydown", dismissOnEscape);
    document.addEventListener("pointerdown", dismissOutside);
    return () => {
      document.removeEventListener("keydown", dismissOnEscape);
      document.removeEventListener("pointerdown", dismissOutside);
    };
  }, [shell, open, closeDrawer]);
}
