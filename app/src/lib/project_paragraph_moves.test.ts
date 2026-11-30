import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import type { ScreenplayParagraph } from "./fdx";
import { mapParagraph, paragraphText } from "./project_document";
import { moveSceneInStore, removeDuplicateParagraphs } from "./project_paragraph_moves";

const script: ScreenplayParagraph[] = [
  { id: "s1", type: "scene-heading", text: "INT. A" },
  { id: "p1", type: "action", text: "A body." },
  { id: "s2", type: "scene-heading", text: "INT. B" },
  { id: "p2", type: "action", text: "B body." },
  { id: "s3", type: "scene-heading", text: "INT. C" },
];

const store = (doc: Y.Doc) => doc.getArray<Y.Map<unknown>>("paragraphs");
const ids = (doc: Y.Doc) => store(doc).map((paragraph) => paragraph.get("id"));
const texts = (doc: Y.Doc) => store(doc).map(paragraphText);
const textOf = (doc: Y.Doc, id: string) =>
  store(doc)
    .toArray()
    .find((paragraph) => paragraph.get("id") === id)
    ?.get("text") as Y.Text;

const peers = (clients: number[]) => {
  const docs = clients.map((client) => {
    const doc = new Y.Doc();
    doc.clientID = client;
    return doc;
  });
  store(docs[0]).push(script.map(mapParagraph));
  for (const doc of docs.slice(1)) Y.applyUpdate(doc, Y.encodeStateAsUpdate(docs[0]));
  return docs;
};

const sync = (a: Y.Doc, b: Y.Doc) => {
  const toB = Y.encodeStateAsUpdate(a, Y.encodeStateVector(b));
  const toA = Y.encodeStateAsUpdate(b, Y.encodeStateVector(a));
  Y.applyUpdate(b, toB);
  Y.applyUpdate(a, toA);
};

describe("moveSceneInStore", () => {
  it("moves a scene and its paragraphs before another scene or to the end", () => {
    const [doc] = peers([1]);
    expect(moveSceneInStore(store(doc), "s2", "s1")).toBe(true);
    expect(ids(doc)).toEqual(["s2", "p2", "s1", "p1", "s3"]);
    expect(texts(doc)).toEqual(["INT. B", "B body.", "INT. A", "A body.", "INT. C"]);
    expect(moveSceneInStore(store(doc), "s2", null)).toBe(true);
    expect(ids(doc)).toEqual(["s1", "p1", "s3", "s2", "p2"]);
  });

  it("leaves the store alone for no-op or invalid moves", () => {
    const [doc] = peers([1]);
    expect(moveSceneInStore(store(doc), "s1", "s1")).toBe(false);
    expect(moveSceneInStore(store(doc), "s1", "s2")).toBe(false);
    expect(moveSceneInStore(store(doc), "p1", null)).toBe(false);
    expect(moveSceneInStore(store(doc), "s1", "missing")).toBe(false);
    expect(ids(doc)).toEqual(script.map((paragraph) => paragraph.id));
  });

  it("keeps the Y.Text of paragraphs outside the moved scene", () => {
    const [doc] = peers([1]);
    const untouched = textOf(doc, "p1");
    moveSceneInStore(store(doc), "s2", "s1");
    expect(textOf(doc, "p1")).toBe(untouched);
  });

  it("keeps a collaborator's concurrent edit to a paragraph outside the moved scene", () => {
    const [a, b] = peers([1, 2]);
    textOf(b, "p1").insert("A body.".length, " PEER EDIT");
    moveSceneInStore(store(a), "s2", "s1");
    sync(a, b);
    for (const doc of [a, b]) {
      expect(ids(doc)).toEqual(["s2", "p2", "s1", "p1", "s3"]);
      expect(texts(doc)[3]).toBe("A body. PEER EDIT");
    }
  });

  it("keeps a collaborator's concurrent edit when the other scene is the one dragged", () => {
    // The issue's scenario: B edits scene B while A drags scene A below it.
    const [a, b] = peers([1, 2]);
    textOf(b, "p2").insert("B body.".length, " PEER EDIT");
    moveSceneInStore(store(a), "s1", "s3");
    sync(a, b);
    for (const doc of [a, b]) {
      expect(ids(doc)).toEqual(["s2", "p2", "s1", "p1", "s3"]);
      expect(texts(doc)[1]).toBe("B body. PEER EDIT");
    }
  });

  it("never duplicates paragraphs when peers move different scenes concurrently", () => {
    const [a, b] = peers([1, 2]);
    moveSceneInStore(store(a), "s2", "s1");
    moveSceneInStore(store(b), "s3", "s1");
    sync(a, b);
    expect(ids(a)).toEqual(ids(b));
    expect(new Set(ids(a)).size).toBe(script.length);
    expect([...ids(a)].sort()).toEqual(script.map((paragraph) => paragraph.id).sort());
  });

  it("converges on one copy after duplicate repair when peers move the same scene", () => {
    const [a, b] = peers([1, 2]);
    moveSceneInStore(store(a), "s2", "s1");
    moveSceneInStore(store(b), "s2", null);
    sync(a, b);
    expect(ids(a)).toHaveLength(script.length + 2);

    // Both peers repair at once, then sync again.
    removeDuplicateParagraphs(store(a));
    removeDuplicateParagraphs(store(b));
    sync(a, b);
    expect(ids(a)).toEqual(ids(b));
    expect([...ids(a)].sort()).toEqual(script.map((paragraph) => paragraph.id).sort());
    expect(texts(a)).toContain("B body.");
  });
});

describe("removeDuplicateParagraphs", () => {
  it("returns 0 and changes nothing without duplicates", () => {
    const [doc] = peers([1]);
    expect(removeDuplicateParagraphs(store(doc))).toBe(0);
    expect(ids(doc)).toEqual(script.map((paragraph) => paragraph.id));
  });

  it("keeps the same copy on every peer even when they repair different views", () => {
    const [a, b, c] = peers([1, 2, 3]);
    moveSceneInStore(store(a), "s3", "s1");
    moveSceneInStore(store(b), "s3", "s2");
    moveSceneInStore(store(c), "s3", null);
    sync(a, b);
    removeDuplicateParagraphs(store(a));
    sync(b, c);
    removeDuplicateParagraphs(store(c));
    sync(a, c);
    sync(a, b);
    for (const doc of [a, b, c]) expect(ids(doc).filter((id) => id === "s3")).toHaveLength(1);
    expect(ids(a)).toEqual(ids(b));
    expect(ids(a)).toEqual(ids(c));
  });
});
