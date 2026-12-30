import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { readParagraph } from "./project_document";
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
