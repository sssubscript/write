import { describe, expect, it } from "vitest";
import { annotationSegments, transformAnnotation, transformAnnotations } from "./annotation_ranges";

describe("annotation ranges", () => {
  it("splits screenplay text into annotation-marked display segments", () => {
    expect(annotationSegments("FADE IN", [{ kind: "highlight", start: 0, end: 4 }])).toEqual([
      { text: "FADE", kinds: ["highlight"] },
      { text: " IN", kinds: [] },
    ]);
  });

  it("shifts annotations after an edit and truncates annotations cut by it", () => {
    const annotations = [
      {
        id: "shift",
        paragraphId: "p",
        kind: "highlight" as const,
        start: 5,
        end: 7,
        quote: "IN",
        body: "",
        createdAt: "now",
      },
      {
        id: "cut",
        paragraphId: "p",
        kind: "comment" as const,
        start: 0,
        end: 4,
        quote: "FADE",
        body: "",
        createdAt: "now",
      },
    ];

    expect(
      transformAnnotations(annotations, [{ index: 2, deleteCount: 2, insert: "" }], "FA IN"),
    ).toEqual([
      { ...annotations[0], start: 3, end: 5, quote: "IN" },
      { ...annotations[1], start: 0, end: 2, quote: "FA" },
    ]);
  });
  describe("a change that runs past a note's end (#418)", () => {
    // `opens the door` in `Mara opens the door.`
    const note = {
      id: "n",
      paragraphId: "p",
      kind: "highlight" as const,
      start: 5,
      end: 19,
      quote: "opens the door",
      body: "",
      createdAt: "now",
    };

    it("ends the note at the change start when the new text is longer", () => {
      // `door.` -> `window, slowly.`
      expect(
        transformAnnotation(note, { index: 15, deleteCount: 5, insert: "window, slowly." }),
      ).toEqual({ ...note, start: 5, end: 15 });
    });

    it("keeps the note's surviving text when the new text is shorter", () => {
      // `ns the door.` -> `Z`
      expect(transformAnnotation(note, { index: 8, deleteCount: 12, insert: "Z" })).toEqual({
        ...note,
        start: 5,
        end: 8,
      });
    });

    it("drops the note when the change covers all of it", () => {
      expect(
        transformAnnotation(note, { index: 4, deleteCount: 16, insert: "longer text here!" }),
      ).toBeNull();
    });

    it("still extends the note over text inserted inside it or replacing its own tail", () => {
      expect(transformAnnotation(note, { index: 10, deleteCount: 0, insert: "XY" })).toEqual({
        ...note,
        end: 21,
      });
      expect(transformAnnotation(note, { index: 15, deleteCount: 4, insert: "window" })).toEqual({
        ...note,
        end: 21,
      });
    });

    it("still moves the note's start past a change that covers it", () => {
      expect(transformAnnotation(note, { index: 0, deleteCount: 8, insert: "AB" })).toEqual({
        ...note,
        start: 2,
        end: 13,
      });
    });
  });
});
