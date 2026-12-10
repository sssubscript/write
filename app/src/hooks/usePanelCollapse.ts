import { type SetStateAction, useCallback, useEffect, useState } from "react";
import { loadPanelPreferences, savePanelPreferences } from "../lib/panel_preferences";

const compactLayoutQuery = "(max-width: 760px)";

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

/** Collapsed state of the left (scenes) and right (notes) panels, persisted across visits. */
export function usePanelCollapse() {
  const [scenes, setScenes] = useState<ScenesPanel>(() => ({
    preferred: initialPanelPreferences().scenesCollapsed,
    autoCollapsed: false,
  }));
  const [notesCollapsed, setNotesCollapsed] = useState(
    () => initialPanelPreferences().notesCollapsed,
  );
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
    };
    compactLayout.addEventListener("change", followLayout);
    return () => compactLayout.removeEventListener("change", followLayout);
  }, []);

  useEffect(() => {
    savePanelPreferences({ scenesCollapsed: scenes.preferred, notesCollapsed });
  }, [notesCollapsed, scenes.preferred]);

  return { scenesCollapsed, setScenesCollapsed, notesCollapsed, setNotesCollapsed };
}
