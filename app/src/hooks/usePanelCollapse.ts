import { useEffect, useState } from "react";
import { loadPanelPreferences, savePanelPreferences } from "../lib/panel_preferences";

const compactLayoutQuery = "(max-width: 760px)";

const initialPanelPreferences = () =>
  loadPanelPreferences(
    typeof window !== "undefined" && window.matchMedia(compactLayoutQuery).matches,
  );

/** Collapsed state of the left (scenes) and right (notes) panels, persisted across visits. */
export function usePanelCollapse() {
  const [scenesCollapsed, setScenesCollapsed] = useState(
    () => initialPanelPreferences().scenesCollapsed,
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
    savePanelPreferences({ scenesCollapsed, notesCollapsed });
  }, [notesCollapsed, scenesCollapsed]);

  return { scenesCollapsed, setScenesCollapsed, notesCollapsed, setNotesCollapsed };
}
