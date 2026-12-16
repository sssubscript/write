import { describe, expect, it } from "vitest";
import { textPosition } from "./caret_geometry";

// "a" + <b>"bc"</b> + "d": three text nodes holding four characters.
const splitText = () => {
  const root = document.createElement("div");
  root.innerHTML = "a<b>bc</b>d";
  const [first, bold, last] = Array.from(root.childNodes);
  return { root, first, middle: bold.firstChild!, last };
};

describe("textPosition", () => {
  it("places offsets inside the first text node", () => {
    const { root, first } = splitText();
    expect(textPosition(root, 0)).toEqual({ node: first, offset: 0 });
  });

  it("keeps a boundary offset at the end of the earlier text node", () => {
    const { root, first, middle } = splitText();
    expect(textPosition(root, 1)).toEqual({ node: first, offset: 1 });
    expect(textPosition(root, 3)).toEqual({ node: middle, offset: 2 });
  });

  it("walks past earlier text nodes, including nested ones", () => {
    const { root, middle, last } = splitText();
    expect(textPosition(root, 2)).toEqual({ node: middle, offset: 1 });
    expect(textPosition(root, 4)).toEqual({ node: last, offset: 1 });
  });

  it("returns null for an offset past the end of the text", () => {
    const { root } = splitText();
    expect(textPosition(root, 5)).toBeNull();
  });

  it("returns null when the root has no text", () => {
    expect(textPosition(document.createElement("div"), 0)).toBeNull();
  });
});
