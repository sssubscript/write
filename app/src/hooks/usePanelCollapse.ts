import { useEffect, useState } from "react";
import { loadPanelPreferences, savePanelPreferences } from "../lib/panel_preferences";
import { compactLayoutQuery, useMediaQuery } from "./useMediaQuery";

const initialPanelPreferences = () =>
  loadPanelPreferences(
    typeof window !== "undefined" && window.matchMedia(compactLayoutQuery).matches,
  );

/**
 * Collapsed state of the left (scenes) and right (notes) panels, persisted across visits.
 *
 * At phone widths the right panel is a drawer over the script. Whether that drawer is open is
 * kept apart from the saved desktop preference: it always starts closed, and opening either
 * drawer closes the other so they never cover each other.
 */
export function usePanelCollapse() {
  const compact = useMediaQuery(compactLayoutQuery);
  const [scenesCollapsed, setScenesCollapsed] = useState(
    () => initialPanelPreferences().scenesCollapsed,
  );
  const [notesCollapsed, setNotesCollapsed] = useState(
    () => initialPanelPreferences().notesCollapsed,
  );
  const [notesDrawerOpen, setNotesDrawerOpen] = useState(false);

  useEffect(() => {
    const compactLayout = window.matchMedia(compactLayoutQuery);
    const collapseDrawer = (event: MediaQueryListEvent) => {
      if (event.matches) setScenesCollapsed(true);
      setNotesDrawerOpen(false);
    };
    compactLayout.addEventListener("change", collapseDrawer);
    return () => compactLayout.removeEventListener("change", collapseDrawer);
  }, []);

  useEffect(() => {
    savePanelPreferences({ scenesCollapsed, notesCollapsed });
  }, [notesCollapsed, scenesCollapsed]);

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
