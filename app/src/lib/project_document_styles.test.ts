import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import type { ScreenplayParagraph } from "./fdx";
import {
  carryJoinedStyles,
  mapParagraph,
  readParagraph,
  updateYText,
  updateYTextStyles,
} from "./project_document";
import { replaceParagraphs } from "./project_paragraph_replace";

const styled: ScreenplayParagraph = {
  id: "p1",
  type: "action",
  text: "She is not alone.",
  styles: [
    { start: 7, end: 10, styles: ["italic"] },
    { start: 11, end: 16, styles: ["bold", "underline"] },
  ],
};

const stored = (paragraph: ScreenplayParagraph) => {
  const doc = new Y.Doc();
  const store = doc.getArray<Y.Map<unknown>>("paragraphs");
  store.push([mapParagraph(paragraph)]);
  return { doc, store, map: store.get(0), text: store.get(0).get("text") as Y.Text };
};

describe("styled paragraphs in the shared document", () => {
  it("stores styled ranges as text formatting and reads them back", () => {
    const { map, text } = stored(styled);
    expect(text.toString()).toBe(styled.text);
    expect(readParagraph(map)).toEqual(styled);
  });

  it("reads an unstyled paragraph without a styles field", () => {
    const { map } = stored({ id: "p2", type: "action", text: "Plain." });
    expect(readParagraph(map)).toEqual({ id: "p2", type: "action", text: "Plain." });
  });

  it("gives typed text the styles of the text before it", () => {
    const { map, text } = stored(styled);
    updateYText(text, "She is nott alone.");
    updateYText(text, "Oh, she is nott alone.");
    expect(readParagraph(map).styles).toEqual([
      { start: 11, end: 15, styles: ["italic"] },
      { start: 16, end: 21, styles: ["bold", "underline"] },
    ]);
  });

  it("drops a styled range whose text is deleted", () => {
    const { map, text } = stored(styled);
    updateYText(text, "She is  alone.");
    expect(readParagraph(map).styles).toEqual([
      { start: 8, end: 13, styles: ["bold", "underline"] },
    ]);
  });

  it("restyles a shared text in place, and leaves it untouched when the styles match", () => {
    const { doc, map, text } = stored(styled);
    let updates = 0;
    doc.on("update", () => updates++);
    updateYTextStyles(text, styled.styles);
    expect(updates).toBe(0);
    updateYTextStyles(text, [{ start: 0, end: 3, styles: ["strikeout"] }]);
    expect(readParagraph(map).styles).toEqual([{ start: 0, end: 3, styles: ["strikeout"] }]);
    updateYTextStyles(text, undefined);
    expect(readParagraph(map)).not.toHaveProperty("styles");
  });

  it("replaces a kept paragraph's styles along with its text", () => {
    const { doc, store } = stored(styled);
    doc.transact(() =>
      replaceParagraphs(store, [
        { ...styled, text: "She is not alone!", styles: [{ start: 0, end: 3, styles: ["bold"] }] },
      ]),
    );
    expect(store.toArray().map(readParagraph)).toEqual([
      {
        ...styled,
        text: "She is not alone!",
        styles: [{ start: 0, end: 3, styles: ["bold"] }],
      },
    ]);
  });

  it("keeps the styles of text a join moves, instead of those of the text it follows", () => {
    const doc = new Y.Doc();
    const store = doc.getArray<Y.Map<unknown>>("paragraphs");
    store.push([
      mapParagraph({
        id: "a",
        type: "action",
        text: "Ends bold",
        styles: [{ start: 5, end: 9, styles: ["bold"] }],
      }),
      mapParagraph({
        id: "b",
        type: "action",
        text: "plain then italic",
        styles: [{ start: 11, end: 17, styles: ["italic"] }],
      }),
    ]);
    const [first, second] = store.toArray();
    updateYText(first.get("text") as Y.Text, "Ends boldplain then italic");
    expect(readParagraph(first).styles).toEqual([{ start: 5, end: 26, styles: ["bold"] }]);
    carryJoinedStyles(first, second, { keptFrom: 0, offset: 9 });
    expect(readParagraph(first).styles).toEqual([
      { start: 5, end: 9, styles: ["bold"] },
      { start: 20, end: 26, styles: ["italic"] },
    ]);
  });
});
