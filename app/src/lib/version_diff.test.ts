import { describe, expect, it } from "vitest";
import { diffSegments, styledDiffSegments } from "./version_diff";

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

describe("styledDiffSegments", () => {
  it("shows an unchanged paragraph with the version's styles", () => {
    const paragraph = {
      text: "Mara walks in.",
      styles: [{ start: 0, end: 4, styles: ["bold" as const] }],
    };
    expect(styledDiffSegments(paragraph, paragraph)).toEqual([
      { type: "same", text: "Mara", styles: ["bold"] },
      { type: "same", text: " walks in.", styles: [] },
    ]);
  });

  it("marks shared text whose styles differ as restyled, in the version's styles", () => {
    expect(
      styledDiffSegments(
        { text: "Mara walks in.", styles: [{ start: 5, end: 10, styles: ["italic"] }] },
        { text: "Mara walks in.", styles: [{ start: 0, end: 4, styles: ["bold"] }] },
      ),
    ).toEqual([
      { type: "restyled", text: "Mara", styles: ["bold"] },
      { type: "same", text: " ", styles: [] },
      { type: "restyled", text: "walks", styles: [] },
      { type: "same", text: " in.", styles: [] },
    ]);
  });

  it("treats the same styles listed in another order as unchanged", () => {
    expect(
      styledDiffSegments(
        { text: "Go", styles: [{ start: 0, end: 2, styles: ["italic", "bold"] }] },
        { text: "Go", styles: [{ start: 0, end: 2, styles: ["bold", "italic"] }] },
      ),
    ).toEqual([{ type: "same", text: "Go", styles: ["bold", "italic"] }]);
  });

  it("styles added text from the version and leaves removed live text plain", () => {
    expect(
      styledDiffSegments(
        { text: "INT. KITCHEN - DAY", styles: [{ start: 5, end: 12, styles: ["underline"] }] },
        { text: "INT. GARAGE - DAY", styles: [{ start: 5, end: 17, styles: ["bold"] }] },
      ),
    ).toEqual([
      { type: "same", text: "INT. ", styles: [] },
      { type: "removed", text: "KITCHEN", styles: [] },
      { type: "added", text: "GARAGE", styles: ["bold"] },
      { type: "restyled", text: " - DAY", styles: ["bold"] },
    ]);
  });

  it("keeps offsets aligned past characters outside the Basic Multilingual Plane", () => {
    expect(
      styledDiffSegments(
        { text: "🎬 Go", styles: [] },
        { text: "🎬 Go", styles: [{ start: 3, end: 5, styles: ["bold"] }] },
      ),
    ).toEqual([
      { type: "same", text: "🎬 ", styles: [] },
      { type: "restyled", text: "Go", styles: ["bold"] },
    ]);
  });

  it("shows a paragraph new in the version as added", () => {
    expect(styledDiffSegments({ text: "" }, { text: "Hi" })).toEqual([
      { type: "added", text: "Hi", styles: [] },
    ]);
  });
});
