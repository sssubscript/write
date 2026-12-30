import { describe, expect, it } from "vitest";
import { scriptNotes } from "./fdx_notes";
import type { Signed } from "./identity";
import type { Annotation, AnnotationAnchor, AnnotationEntry } from "./project_types";

const note = (fields: Partial<Annotation>): Annotation => ({
  id: "note",
  paragraphId: "p1",
  kind: "comment",
  start: 0,
  end: 4,
  quote: "Rain",
  body: "",
  createdAt: "2026-01-01T00:00:00.000Z",
  ...fields,
});

const signed = <T>(payload: T) =>
  ({ payload, author: { id: "me" }, signature: "sig" }) as unknown as Signed<T>;

describe("scriptNotes", () => {
  it("writes each note's text, with a replacement as part of it", () => {
    const entries: AnnotationEntry[] = [
      signed(note({ body: "  Too wet?  " })),
      signed(note({ kind: "replace", body: "Drier", replacement: "Snow" })),
      signed(note({ kind: "replace", replacement: "Hail" })),
      signed(note({ kind: "highlight" })),
    ];

    expect(scriptNotes(entries).map(({ body }) => body)).toEqual([
      "Too wet?",
      "Drier\nReplace with: Snow",
      "Replace with: Hail",
      "",
    ]);
  });

  it("marks the text where later edits moved the note", () => {
    const entry: AnnotationEntry = {
      ...signed(note({ id: "moved", body: "Moved" })),
      anchor: signed<AnnotationAnchor>({
        annotationId: "moved",
        paragraphId: "p2",
        start: 5,
        end: 9,
        quote: "Rain",
        createdAt: "2026-01-02T00:00:00.000Z",
      }),
    };

    expect(scriptNotes([entry])).toEqual([{ paragraphId: "p2", start: 5, end: 9, body: "Moved" }]);
  });
});
