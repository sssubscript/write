import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadPanelPreferences, savePanelPreferences } from "./panel_preferences";

describe("panel preferences", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it("uses a collapsed scene panel only as the compact-layout default", () => {
    expect(loadPanelPreferences(true)).toEqual({ scenesCollapsed: true, notesCollapsed: false });
    expect(loadPanelPreferences(false)).toEqual({ scenesCollapsed: false, notesCollapsed: false });
  });

  it("restores saved panel collapse state", () => {
    savePanelPreferences({ scenesCollapsed: false, notesCollapsed: true });

    expect(loadPanelPreferences(true)).toEqual({ scenesCollapsed: false, notesCollapsed: true });
  });

  it.each([true, false])(
    "falls back to the default layout when stored preferences are not valid JSON (compact %s)",
    (compactLayout) => {
      localStorage.setItem("subscript.editor.panel-preferences.v1", "{not json");

      expect(loadPanelPreferences(compactLayout)).toEqual({
        scenesCollapsed: compactLayout,
        notesCollapsed: false,
      });
    },
  );

  it.each([true, false])(
    "falls back to the default layout when storage cannot be read (compact %s)",
    (compactLayout) => {
      savePanelPreferences({ scenesCollapsed: !compactLayout, notesCollapsed: true });
      vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
        throw new DOMException("denied", "SecurityError");
      });

      expect(loadPanelPreferences(compactLayout)).toEqual({
        scenesCollapsed: compactLayout,
        notesCollapsed: false,
      });
    },
  );

  it("ignores stored preferences with missing or non-boolean fields", () => {
    localStorage.setItem(
      "subscript.editor.panel-preferences.v1",
      JSON.stringify({ scenesCollapsed: "yes", notesCollapsed: true }),
    );

    expect(loadPanelPreferences(false)).toEqual({ scenesCollapsed: false, notesCollapsed: false });
  });
});
