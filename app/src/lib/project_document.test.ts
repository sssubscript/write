import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import type { ScreenplayParagraph } from "./fdx";
import { mapParagraph, readParagraph } from "./project_document";
import { replaceParagraphs } from "./project_paragraph_replace";

const lockedScene: ScreenplayParagraph = {
  id: "scene",
  type: "scene-heading",
  text: "INT. ROOM - DAY",
  lockedPage: { page: "12A", offset: 0, level: 1 },
};

const storeOf = (paragraphs: ScreenplayParagraph[]) => {
  const store = new Y.Doc().getArray<Y.Map<unknown>>("paragraphs");
  store.push(paragraphs.map(mapParagraph));
  return store;
};

describe("stored locked pages", () => {
  it("keeps a paragraph's locked page in the shared document", () => {
    const store = storeOf([lockedScene, { id: "action", type: "action", text: "Rain." }]);
    expect(store.toArray().map(readParagraph)).toEqual([
      lockedScene,
      { id: "action", type: "action", text: "Rain." },
    ]);
  });

  it("restores and clears locked pages on kept paragraphs", () => {
    const store = storeOf([lockedScene]);
    store.doc!.transact(() =>
      replaceParagraphs(store, [{ ...lockedScene, lockedPage: { page: "13", offset: 4 } }]),
    );
    expect(readParagraph(store.get(0)).lockedPage).toEqual({ page: "13", offset: 4 });
    const { lockedPage: _, ...unlocked } = lockedScene;
    store.doc!.transact(() => replaceParagraphs(store, [unlocked]));
    expect(readParagraph(store.get(0))).toEqual(unlocked);
  });
});
