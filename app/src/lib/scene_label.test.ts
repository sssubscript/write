import { describe, expect, it } from "vitest";
import { sceneLabel, sceneListNumber } from "./scene_label";

describe("sceneListNumber", () => {
  const heading = { id: "s", type: "scene-heading" as const, text: "INT. ROOM" };

  it("numbers scenes by position when the script has no imported numbers", () => {
    expect(sceneListNumber(heading, 0, false)).toBe("01");
    expect(sceneListNumber(heading, 11, false)).toBe("12");
  });

  it("shows an imported number as written", () => {
    expect(sceneListNumber({ ...heading, sceneNumber: "12A" }, 0, true)).toBe("12A");
  });

  it("leaves a scene added in Write unnumbered once the script has imported numbers", () => {
    expect(sceneListNumber(heading, 3, true)).toBe("");
  });

  it("keeps the heading text as the label", () => {
    expect(sceneLabel({ ...heading, sceneNumber: "4" }, 0)).toBe("INT. ROOM");
  });
});
