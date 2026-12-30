import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import type { ScreenplayParagraph } from "./fdx";
import { mapParagraph, readParagraph } from "./project_document";
import { orderedParagraphs, withOrderKeys } from "./project_paragraph_order";
import { replaceParagraphs } from "./project_paragraph_replace";

const store = (doc: Y.Doc) => doc.getArray<Y.Map<unknown>>("paragraphs");

/** Stores `paragraphs` in a fresh document, since a detached Y.Text reads as empty. */
const stored = (paragraphs: ScreenplayParagraph[]) => {
  const doc = new Y.Doc();
  store(doc).push(paragraphs.map(mapParagraph));
  return store(doc).toArray();
};

describe("stored paragraph layout (#460)", () => {
  it("keeps forced page breaks and alignment in the shared document", () => {
    const paragraphs: ScreenplayParagraph[] = [
      { id: "a", type: "general", text: "Segment 2", startsNewPage: true },
      { id: "b", type: "action", text: "THE END", alignment: "center" },
      { id: "c", type: "action", text: "Plain." },
    ];

    expect(stored(paragraphs).map(readParagraph)).toEqual(paragraphs);
  });

  it("ignores stored layout values it does not know", () => {
    const [map] = stored([{ id: "a", type: "action", text: "x" }]);
    map.set("startsNewPage", "yes");
    map.set("alignment", "diagonal");

    expect(readParagraph(map)).toEqual({ id: "a", type: "action", text: "x" });
  });

  it("restores a version's layout onto kept paragraphs", () => {
    const doc = new Y.Doc();
    store(doc).push(
      withOrderKeys([
        { id: "a", type: "general", text: "Segment 2", startsNewPage: true },
        { id: "b", type: "action", text: "THE END" },
      ]),
    );
    const kept = store(doc).toArray();

    doc.transact(() =>
      replaceParagraphs(store(doc), [
        { id: "a", type: "general", text: "Segment 2" },
        { id: "b", type: "action", text: "THE END", alignment: "center" },
      ]),
    );

    expect(store(doc).toArray()).toEqual(kept);
    expect(orderedParagraphs(store(doc)).map(readParagraph)).toEqual([
      { id: "a", type: "general", text: "Segment 2" },
      { id: "b", type: "action", text: "THE END", alignment: "center" },
    ]);
  });
});
