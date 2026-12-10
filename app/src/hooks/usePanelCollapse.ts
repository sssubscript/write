import { type SetStateAction, useCallback, useEffect, useState } from "react";
import { loadPanelPreferences, savePanelPreferences } from "../lib/panel_preferences";
import { compactLayoutQuery, useMediaQuery } from "./useMediaQuery";

const initialPanelPreferences = () =>
  loadPanelPreferences(
    typeof window !== "undefined" && window.matchMedia(compactLayoutQuery).matches,
  );

type ScenesPanel = {
  /** The collapsed state the user last chose; the only scenes value that is persisted. */
  preferred: boolean;
  /** Collapsed automatically because the window narrowed to phone width. */
  autoCollapsed: boolean;
};

/**
 * Collapsed state of the left (scenes) and right (notes) panels, persisted across visits.
 *
 * At phone widths the right panel is a drawer over the script. Whether that drawer is open is
 * kept apart from the saved desktop preference: it always starts closed, and opening either
 * drawer closes the other so they never cover each other.
 */
export function usePanelCollapse() {
  const compact = useMediaQuery(compactLayoutQuery);
  const [scenes, setScenes] = useState<ScenesPanel>(() => ({
    preferred: initialPanelPreferences().scenesCollapsed,
    autoCollapsed: false,
  }));
  const [notesCollapsed, setNotesCollapsed] = useState(
    () => initialPanelPreferences().notesCollapsed,
  );
  const [notesDrawerOpen, setNotesDrawerOpen] = useState(false);
  const scenesCollapsed = scenes.autoCollapsed || scenes.preferred;

  const setScenesCollapsed = useCallback((value: SetStateAction<boolean>) => {
    setScenes((current) => ({
      preferred:
        typeof value === "function" ? value(current.autoCollapsed || current.preferred) : value,
      autoCollapsed: false,
    }));
  }, []);

  useEffect(() => {
    const compactLayout = window.matchMedia(compactLayoutQuery);
    // Narrowing to phone width collapses the drawer only for as long as the window stays narrow;
    // widening again brings back whatever the user last chose.
    const followLayout = (event: MediaQueryListEvent) => {
      setScenes((current) =>
        current.autoCollapsed === event.matches
          ? current
          : { ...current, autoCollapsed: event.matches },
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
    if (compact && scenesCollapsed) setNotesDrawerOpen(false);
    setScenesCollapsed(!scenesCollapsed);
  };
  const toggleNotes = () => {
    if (!compact) {
      setNotesCollapsed(!notesCollapsed);
      return;
    }
    if (!notesDrawerOpen) setScenesCollapsed(true);
    setNotesDrawerOpen(!notesDrawerOpen);
  };

  return {
    scenesCollapsed,
    notesCollapsed: compact ? !notesDrawerOpen : notesCollapsed,
    toggleScenes,
    toggleNotes,
  };
}
