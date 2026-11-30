import { describe, expect, it, vi } from "vitest";
import type { Signed } from "./identity";
import { annotationsAfterEdit } from "./project_annotations";
import type { Annotation } from "./project_types";

const annotation = (id: string, start: number, end: number, text: string): Annotation => ({
  id,
  paragraphId: "p1",
  kind: "highlight",
  start,
  end,
  quote: text.slice(start, end),
  body: "",
  createdAt: "2026-01-01T00:00:00.000Z",
});

const signed = (payload: Annotation) => ({ payload }) as Signed<Annotation>;

const text = "Rain falls on the roof.";
const rain = signed(annotation("rain", 0, 4, text));
const roof = signed(annotation("roof", 18, 22, text));

describe("annotationsAfterEdit", () => {
  it("is null when the edit leaves every annotation where it was", async () => {
    const sign = vi.fn();
    const edit = { after: `${text}!`, changes: [{ index: 23, deleteCount: 0, insert: "!" }] };
    expect(await annotationsAfterEdit([rain, roof], edit, sign)).toBeNull();
    expect(sign).not.toHaveBeenCalled();
  });

  it("re-signs only the annotations the edit moved, keeping the others as signed", async () => {
    const sign = vi.fn(async (payload: Annotation) => ({ ...signed(payload), resigned: true }));
    const edit = {
      after: "Rain falls on the old roof.",
      changes: [{ index: 14, deleteCount: 0, insert: "old " }],
    };
    const result = await annotationsAfterEdit([rain, roof], edit, sign);
    expect(result?.[0]).toBe(rain);
    expect(result?.[1]).toEqual({
      payload: { ...roof.payload, start: 22, end: 26, quote: "roof" },
      resigned: true,
    });
    expect(sign).toHaveBeenCalledTimes(1);
  });
});
