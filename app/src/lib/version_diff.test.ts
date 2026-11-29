import { describe, expect, it } from "vitest";
import { diffSegments } from "./version_diff";

describe("diffSegments", () => {
  it("returns the unchanged text alone when both versions match", () => {
    expect(diffSegments("FADE IN:", "FADE IN:")).toEqual([{ type: "same", text: "FADE IN:" }]);
  });

  it("marks the changed middle as removed from the live text and added in the saved version", () => {
    expect(diffSegments("INT. KITCHEN - NIGHT", "INT. GARAGE - NIGHT")).toEqual([
      { type: "same", text: "INT. " },
      { type: "removed", text: "KITCHEN" },
      { type: "added", text: "GARAGE" },
      { type: "same", text: " - NIGHT" },
    ]);
  });

  it("does not let the shared suffix overlap the shared prefix", () => {
    expect(diffSegments("aa", "aaa")).toEqual([
      { type: "same", text: "aa" },
      { type: "added", text: "a" },
    ]);
  });
});
