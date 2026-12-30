import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import type { ScreenplayParagraph } from "./fdx";
import { mapParagraph, readParagraph } from "./project_document";
import { replaceParagraphs } from "./project_paragraph_replace";

const storeWith = (paragraphs: ScreenplayParagraph[]) => {
  const doc = new Y.Doc();
  const store = doc.getArray<Y.Map<unknown>>("paragraphs");
  store.push(paragraphs.map(mapParagraph));
  return { doc, store };
};

describe("replaceParagraphs", () => {
  it("sets, changes, and clears an imported Final Draft type on kept paragraphs", () => {
    const { doc, store } = storeWith([
      { id: "a", type: "action", text: "One." },
      { id: "b", type: "action", text: "Two.", fdxType: "Cast List" },
      { id: "c", type: "action", text: "Three.", fdxType: "Teaser" },
    ]);
    const kept = store.toArray();

    doc.transact(() =>
      replaceParagraphs(store, [
        { id: "a", type: "action", text: "One.", fdxType: "Outline 1" },
        { id: "b", type: "action", text: "Two." },
        { id: "c", type: "action", text: "Three.", fdxType: "Center" },
      ]),
    );

    expect(store.toArray()).toEqual(kept);
    expect(store.toArray().map(readParagraph)).toEqual([
      { id: "a", type: "action", text: "One.", fdxType: "Outline 1" },
      { id: "b", type: "action", text: "Two." },
      { id: "c", type: "action", text: "Three.", fdxType: "Center" },
    ]);
  });
});
