import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import type { ScreenplayParagraph } from "./fdx";
import { mapParagraph, readParagraph } from "./project_document";
import { replaceParagraphs } from "./project_paragraph_replace";

describe("replaceParagraphs scene numbers", () => {
  it("sets, changes, and clears a kept scene heading's number", () => {
    const doc = new Y.Doc();
    const store = doc.getArray<Y.Map<unknown>>("paragraphs");
    const heading = { id: "s1", type: "scene-heading" as const, text: "INT. DEPOT" };
    const read = () => store.toArray().map(readParagraph);

    doc.transact(() => replaceParagraphs(store, [{ ...heading, sceneNumber: "12" }]));
    const kept = store.get(0);
    expect(read()).toEqual([{ ...heading, sceneNumber: "12" }]);

    doc.transact(() => replaceParagraphs(store, [{ ...heading, sceneNumber: "12A" }]));
    expect(store.get(0)).toBe(kept);
    expect(read()).toEqual([{ ...heading, sceneNumber: "12A" }]);

    doc.transact(() => replaceParagraphs(store, [heading]));
    expect(store.get(0)).toBe(kept);
    expect(read()).toEqual([heading]);
    expect(kept.has("sceneNumber")).toBe(false);
  });
});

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

describe("replaceParagraphs dual dialogue", () => {
  it("marks and unmarks a kept paragraph as dual dialogue", () => {
    const { doc, store } = storeWith([
      { id: "a", type: "character", text: "ANNA" },
      { id: "b", type: "character", text: "BEN", dual: true },
    ]);
    const kept = store.toArray();

    doc.transact(() =>
      replaceParagraphs(store, [
        { id: "a", type: "character", text: "ANNA", dual: true },
        { id: "b", type: "character", text: "BEN" },
      ]),
    );

    expect(store.toArray()).toEqual(kept);
    expect(store.toArray().map(readParagraph)).toEqual([
      { id: "a", type: "character", text: "ANNA", dual: true },
      { id: "b", type: "character", text: "BEN" },
    ]);
    expect(kept[0].get("dual")).toBe(true);
    expect(kept[1].has("dual")).toBe(false);
  });
});
