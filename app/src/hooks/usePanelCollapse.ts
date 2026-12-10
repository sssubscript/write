import { type SetStateAction, useCallback, useEffect, useState } from "react";
import { loadPanelPreferences, savePanelPreferences } from "../lib/panel_preferences";

const compactLayoutQuery = "(max-width: 760px)";

const isCompactLayout = () =>
  typeof window !== "undefined" && window.matchMedia(compactLayoutQuery).matches;

const initialPanelPreferences = () => loadPanelPreferences(isCompactLayout());

type ScenesPanel = {
  /** The collapsed state the user last chose at desktop width; the only scenes value persisted. */
  preferred: boolean;
  /** The window is at phone width, where the scenes panel is a drawer over the script. */
  compact: boolean;
  /** The phone drawer's own collapsed state. It starts closed and is never persisted. */
  drawerCollapsed: boolean;
};

const shownCollapsed = (scenes: ScenesPanel) =>
  scenes.compact ? scenes.drawerCollapsed : scenes.preferred;

/**
 * Collapsed state of the left (scenes) and right (notes) panels, persisted across visits.
 * At phone width both panels are drawers over the script. They start closed whenever the window
 * becomes narrow or loads narrow, opening one closes the other, and `closeDrawer` closes them
 * after navigation. The notes drawer's state is never persisted, so it can't overwrite the
 * desktop preference.
 */
export function usePanelCollapse() {
  const [scenes, setScenes] = useState<ScenesPanel>(() => ({
    preferred: initialPanelPreferences().scenesCollapsed,
    compact: isCompactLayout(),
    drawerCollapsed: true,
  }));
  const [notesCollapsed, setNotesCollapsed] = useState(
    () => initialPanelPreferences().notesCollapsed,
  );
  const [notesDrawerOpen, setNotesDrawerOpen] = useState(false);
  const scenesCollapsed = shownCollapsed(scenes);

  const setScenesCollapsed = useCallback((value: SetStateAction<boolean>) => {
    setScenes((current) => {
      const next = typeof value === "function" ? value(shownCollapsed(current)) : value;
      return current.compact
        ? { ...current, drawerCollapsed: next }
        : { ...current, preferred: next };
    });
  }, []);

  const closeDrawer = useCallback(() => {
    setScenes((current) =>
      current.compact && !current.drawerCollapsed ? { ...current, drawerCollapsed: true } : current,
    );
    setNotesDrawerOpen(false);
  }, []);

  useEffect(() => {
    const compactLayout = window.matchMedia(compactLayoutQuery);
    // Narrowing to phone width closes the drawer only for as long as the window stays narrow;
    // widening again brings back whatever the user last chose.
    const followLayout = (event: MediaQueryListEvent) => {
      setScenes((current) =>
        current.compact === event.matches
          ? current
          : { ...current, compact: event.matches, drawerCollapsed: true },
      );
      setNotesDrawerOpen(false);
    };
    compactLayout.addEventListener("change", followLayout);
    return () => compactLayout.removeEventListener("change", followLayout);
  }, []);

  useEffect(() => {
    savePanelPreferences({ scenesCollapsed: scenes.preferred, notesCollapsed });
  }, [notesCollapsed, scenes.preferred]);

  const toggleScenes = () => {
    if (scenes.compact && scenesCollapsed) setNotesDrawerOpen(false);
    setScenesCollapsed(!scenesCollapsed);
  };
  const toggleNotes = () => {
    if (!scenes.compact) {
      setNotesCollapsed(!notesCollapsed);
      return;
    }
    if (!notesDrawerOpen) setScenesCollapsed(true);
    setNotesDrawerOpen(!notesDrawerOpen);
  };

  return {
    scenesCollapsed,
    notesCollapsed: scenes.compact ? !notesDrawerOpen : notesCollapsed,
    toggleScenes,
    toggleNotes,
    closeDrawer,
  };
}

/**
 * Closes the phone drawers on Escape or on a pointer press outside the drawers, the panel toggle
 * buttons, and portaled menus and dialogs, while a drawer is open.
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
      if (target.closest(".scene-panel, .provenance-panel, .panel-visibility-button")) return;
      if (target.closest(".subscript-write-portal-root")) return;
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
