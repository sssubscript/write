import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import type { ScreenplayParagraph } from "./fdx";
import { digest } from "./identity";
import { mapParagraph, paragraphText } from "./project_document";
import {
  moveSceneInStore,
  removeDuplicateParagraphs,
  sceneMoveDigests,
} from "./project_paragraph_moves";
import { insertParagraphAt, orderedParagraphs, withOrderKeys } from "./project_paragraph_order";

const script: ScreenplayParagraph[] = [
  { id: "s1", type: "scene-heading", text: "INT. A" },
  { id: "p1", type: "action", text: "A body." },
  { id: "s2", type: "scene-heading", text: "INT. B" },
  { id: "p2", type: "action", text: "B body." },
  { id: "s3", type: "scene-heading", text: "INT. C" },
];

const store = (doc: Y.Doc) => doc.getArray<Y.Map<unknown>>("paragraphs");
const ids = (doc: Y.Doc) => orderedParagraphs(store(doc)).map((paragraph) => paragraph.get("id"));
const texts = (doc: Y.Doc) => orderedParagraphs(store(doc)).map(paragraphText);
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
  store(docs[0]).push(withOrderKeys(script));
  for (const doc of docs.slice(1)) Y.applyUpdate(doc, Y.encodeStateAsUpdate(docs[0]));
  return docs;
};

// How a peer on a version before order keys moved a scene: delete it and re-insert clones.
const legacyMove = (doc: Y.Doc, from: number, count: number, to: number) => {
  const paragraphs = store(doc);
  doc.transact(() => {
    const moving = paragraphs.slice(from, from + count).map((paragraph) => paragraph.clone());
    paragraphs.delete(from, count);
    paragraphs.insert(to, moving);
  });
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

  it("keeps a collaborator's concurrent edit inside the scene being dragged", () => {
    // #119: B edits scene B while A drags scene B above scene A.
    const [a, b] = peers([1, 2]);
    textOf(b, "p2").insert("B body.".length, " PEER EDIT");
    moveSceneInStore(store(a), "s2", "s1");
    sync(a, b);
    for (const doc of [a, b]) {
      expect(ids(doc)).toEqual(["s2", "p2", "s1", "p1", "s3"]);
      expect(texts(doc)[1]).toBe("B body. PEER EDIT");
    }
  });

  it("moves a scene without deleting or re-inserting any paragraph", () => {
    const [doc] = peers([1]);
    const before = store(doc).toArray();
    moveSceneInStore(store(doc), "s2", null);
    expect(store(doc).toArray()).toEqual(before);
    expect(ids(doc)).toEqual(["s1", "p1", "s3", "s2", "p2"]);
  });

  it("converges without duplicates when peers move the same scene concurrently", () => {
    const [a, b] = peers([1, 2]);
    textOf(b, "p2").insert(0, "PEER ");
    moveSceneInStore(store(a), "s2", "s1");
    moveSceneInStore(store(b), "s2", null);
    sync(a, b);
    expect(ids(a)).toEqual(ids(b));
    expect([...ids(a)].sort()).toEqual(script.map((paragraph) => paragraph.id).sort());
    // One move wins as a whole, so the scene stays together.
    expect(ids(a).indexOf("p2")).toBe(ids(a).indexOf("s2") + 1);
    expect(texts(a)).toContain("PEER B body.");
  });

  it("moves a paragraph a peer inserts into the scene being dragged with the scene", () => {
    const [a, b] = peers([1, 2]);
    insertParagraphAt(store(b), 4, mapParagraph({ id: "p2b", type: "action", text: "More B." }));
    moveSceneInStore(store(a), "s2", "s1");
    sync(a, b);
    expect(ids(a)).toEqual(ids(b));
    expect(ids(a)).toEqual(["s2", "p2", "p2b", "s1", "p1", "s3"]);
    expect(texts(a)).toEqual(["INT. B", "B body.", "More B.", "INT. A", "A body.", "INT. C"]);
  });

  it("moves a paragraph a peer inserts at the start of the scene being dragged", () => {
    const [a, b] = peers([1, 2]);
    insertParagraphAt(store(b), 3, mapParagraph({ id: "p2a", type: "action", text: "First B." }));
    moveSceneInStore(store(a), "s2", null);
    sync(a, b);
    expect(ids(a)).toEqual(ids(b));
    expect(ids(a)).toEqual(["s1", "p1", "s3", "s2", "p2a", "p2"]);
  });

  it("only rewrites the scene heading's key", () => {
    const [doc] = peers([1]);
    const before = store(doc).map((paragraph) => [paragraph.get("order"), paragraph.get("scene")]);
    moveSceneInStore(store(doc), "s2", null);
    const after = store(doc).map((paragraph) => [paragraph.get("order"), paragraph.get("scene")]);
    const changed = store(doc)
      .toArray()
      .filter((_, index) => JSON.stringify(before[index]) !== JSON.stringify(after[index]))
      .map((paragraph) => paragraph.get("id"));
    expect(changed).toEqual(["s2"]);
  });

  it("converges on one copy after duplicate repair when older peers move the same scene", () => {
    const [a, b] = peers([1, 2]);
    legacyMove(a, 2, 2, 0);
    legacyMove(b, 2, 2, 3);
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
    legacyMove(a, 4, 1, 0);
    legacyMove(b, 4, 1, 2);
    legacyMove(c, 4, 1, 4);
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

describe("sceneMoveDigests", () => {
  it("digests the paragraph order before and after the move", async () => {
    const [doc] = peers([1]);
    const digests = await sceneMoveDigests(orderedParagraphs(store(doc)), "s3", "s1");
    expect(digests).toEqual({
      before: await digest(["s1", "p1", "s2", "p2", "s3"]),
      after: await digest(["s3", "s1", "p1", "s2", "p2"]),
    });
  });

  it("is null when the scene is already there", async () => {
    const [doc] = peers([1]);
    expect(await sceneMoveDigests(orderedParagraphs(store(doc)), "s1", "s2")).toBeNull();
  });
});
