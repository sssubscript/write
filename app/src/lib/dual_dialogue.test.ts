import { describe, expect, it } from "vitest";
import { dualDialogueLayout, dualDialogueToggle } from "./dual_dialogue";
import type { ScreenplayParagraph } from "./fdx";

const paragraph = (
  id: string,
  type: ScreenplayParagraph["type"],
  dual?: boolean,
): ScreenplayParagraph => ({ id, type, text: id, ...(dual ? { dual } : {}) });

const speeches = (secondDual: boolean) => [
  paragraph("action", "action"),
  paragraph("ada", "character"),
  paragraph("ada-paren", "parenthetical"),
  paragraph("ada-line", "dialogue"),
  paragraph("lin", "character", secondDual),
  paragraph("lin-line", "dialogue"),
  paragraph("after", "action"),
];

const ids = (paragraphs: ScreenplayParagraph[]) => paragraphs.map(({ id }) => id);

describe("dual dialogue layout", () => {
  it("pairs a flagged speech with the speech before it", () => {
    const layout = dualDialogueLayout(speeches(true));

    expect(layout.map((item) => item.kind)).toEqual(["paragraph", "dual", "paragraph"]);
    const dual = layout[1];
    if (dual.kind !== "dual") throw new Error("expected a pair");
    expect(ids(dual.left)).toEqual(["ada", "ada-paren", "ada-line"]);
    expect(ids(dual.right)).toEqual(["lin", "lin-line"]);
  });

  it("keeps speeches without the flag one after the other", () => {
    expect(dualDialogueLayout(speeches(false)).every((item) => item.kind === "paragraph")).toBe(
      true,
    );
  });

  it("ignores a flag with no speech directly before it", () => {
    const paragraphs = [paragraph("action", "action"), paragraph("lin", "character", true)];

    expect(dualDialogueLayout(paragraphs).map((item) => item.kind)).toEqual([
      "paragraph",
      "paragraph",
    ]);
  });

  it("never pairs the right side of a pair with a third speech", () => {
    const paragraphs = [
      paragraph("a", "character"),
      paragraph("b", "character", true),
      paragraph("c", "character", true),
    ];

    expect(dualDialogueLayout(paragraphs).map((item) => item.kind)).toEqual(["dual", "paragraph"]);
  });
});

describe("making and breaking dual dialogue", () => {
  it("offers to pair a speech with the speech before it", () => {
    expect(dualDialogueToggle(speeches(false), "lin-line")).toEqual({
      characterId: "lin",
      dual: false,
    });
  });

  it("breaks a pair from either side", () => {
    const paragraphs = speeches(true);

    expect(dualDialogueToggle(paragraphs, "ada-paren")).toEqual({ characterId: "lin", dual: true });
    expect(dualDialogueToggle(paragraphs, "lin")).toEqual({ characterId: "lin", dual: true });
  });

  it("offers nothing outside a speech or for the first speech", () => {
    const paragraphs = speeches(false);

    expect(dualDialogueToggle(paragraphs, "action")).toBeNull();
    expect(dualDialogueToggle(paragraphs, "ada-line")).toBeNull();
    expect(dualDialogueToggle(paragraphs, null)).toBeNull();
    expect(dualDialogueToggle(paragraphs, "missing")).toBeNull();
  });
});
