import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  applyDuplicateRepair,
  duplicateRepairs,
  relocatedAnnotation,
  uniqueAnnotations,
} from "./annotation_duplicates";
import type { Signed } from "./identity";
import { replaceParagraphAnnotations } from "./project_annotations";
import type { Annotation, AnnotationEntry } from "./project_types";

const note = (start: number, end: number, quote: string, id = "mar"): Annotation => ({
  id,
  paragraphId: "p1",
  kind: "comment",
  start,
  end,
  quote,
  body: "",
  createdAt: "2026-01-01T00:00:00.000Z",
});

const entry = (payload: Annotation, signature: string): AnnotationEntry =>
  ({ payload, author: { id: "me" }, signature, algorithm: "Ed25519" }) as Signed<Annotation>;

// Alice and Bob each typed one character before "Mara" and each stored a copy shifted by one.
const alice = entry(note(1, 4, "Mar"), "sig-alice");
const bob = entry(note(1, 4, "Mar"), "sig-bob");
const other = entry(note(5, 11, "climbs", "climbs"), "sig-other");
const merged = "abMara climbs the stairs.";

describe("uniqueAnnotations", () => {
  it("keeps the same copy of a note whichever order the copies merged in", () => {
    expect(uniqueAnnotations([alice, other, bob])).toEqual([other, bob]);
    expect(uniqueAnnotations([bob, other, alice])).toEqual([bob, other]);
  });

  it("returns the list unchanged when no note repeats", () => {
    const entries = [alice, other];
    expect(uniqueAnnotations(entries)).toBe(entries);
  });
});

describe("relocatedAnnotation", () => {
  it("is null when the note still covers its quote", () => {
    expect(relocatedAnnotation(note(2, 5, "Mar"), ["Mar"], merged)).toBeNull();
  });

  it("moves the note to the nearest occurrence of a copy's quote", () => {
    expect(relocatedAnnotation(note(1, 4, "Mar"), ["Mar"], merged)).toMatchObject({
      start: 2,
      end: 5,
      quote: "Mar",
    });
    expect(
      relocatedAnnotation(note(14, 17, "the"), ["the"], "the cat and the dog the end"),
    ).toMatchObject({ start: 12, end: 15 });
  });

  it("takes another copy's quote when the kept one no longer occurs", () => {
    expect(relocatedAnnotation(note(0, 4, "Mxar"), ["Mxar", "Myar"], "Myar here")).toMatchObject({
      start: 0,
      end: 4,
      quote: "Myar",
    });
  });

  it("re-quotes the range, clamped to the text, when no quote occurs", () => {
    expect(relocatedAnnotation(note(3, 12, "gone text"), ["gone text"], "short")).toMatchObject({
      start: 3,
      end: 5,
      quote: "rt",
    });
  });
});

describe("duplicate repairs", () => {
  const storeWith = (entries: AnnotationEntry[]) => {
    const store = new Y.Doc().getArray<AnnotationEntry>("annotations");
    store.push(entries);
    return store;
  };

  it("plans nothing when every note has one entry", () => {
    expect(duplicateRepairs([alice, other], () => merged)).toEqual([]);
  });

  it("keeps one copy, moved onto the merged text, where the first copy stood", () => {
    const store = storeWith([alice, other, bob]);
    const [repair] = duplicateRepairs(store.toArray(), () => merged);
    expect(repair.keep).toEqual(bob);
    expect(repair.moved).toMatchObject({ start: 2, end: 5, quote: "Mar" });
    const replacement = entry(repair.moved!, "sig-moved");

    expect(applyDuplicateRepair(store, repair, replacement)).toBe(true);
    expect(store.toArray()).toEqual([replacement, other]);
  });

  it("only deletes the other copies when the kept one already fits the text", () => {
    const store = storeWith([alice, other, bob]);
    const [repair] = duplicateRepairs(store.toArray(), () => "bMara climbs the stairs.");
    expect(repair.moved).toBeNull();

    applyDuplicateRepair(store, repair, repair.keep);
    expect(store.toArray()).toEqual([other, bob]);
  });

  it("keeps one of two identical copies", () => {
    const store = storeWith([bob, other, bob]);
    const [repair] = duplicateRepairs(store.toArray(), () => "bMara climbs the stairs.");

    applyDuplicateRepair(store, repair, repair.keep);
    expect(store.toArray()).toEqual([bob, other]);
  });

  it("skips a repair when the copies changed while it was being signed", () => {
    const store = storeWith([alice, bob]);
    const [repair] = duplicateRepairs(store.toArray(), () => merged);
    store.delete(0, 1);

    expect(applyDuplicateRepair(store, repair, alice)).toBe(false);
    expect(store.toArray()).toEqual([bob]);
  });

  it("converges when two peers repair the same duplicate concurrently", () => {
    const docA = new Y.Doc();
    docA.getArray<AnnotationEntry>("annotations").push([alice, bob]);
    const docB = new Y.Doc();
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));
    const repairOn = (doc: Y.Doc, signature: string) => {
      const store = doc.getArray<AnnotationEntry>("annotations");
      const [repair] = duplicateRepairs(store.toArray(), () => merged);
      applyDuplicateRepair(store, repair, entry(repair.moved!, signature));
    };

    repairOn(docA, "sig-a");
    repairOn(docB, "sig-b");
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));
    Y.applyUpdate(docA, Y.encodeStateAsUpdate(docB));
    // Both inserted a copy at the same place; the second round only deletes.
    for (const doc of [docA, docB]) {
      const store = doc.getArray<AnnotationEntry>("annotations");
      const [repair] = duplicateRepairs(store.toArray(), () => merged);
      expect(repair.moved).toBeNull();
      applyDuplicateRepair(store, repair, repair.keep);
    }
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));
    Y.applyUpdate(docA, Y.encodeStateAsUpdate(docB));

    const stores = [docA, docB].map((doc) => doc.getArray<AnnotationEntry>("annotations"));
    expect(stores[0].toArray()).toEqual(stores[1].toArray());
    expect(stores[0].toArray()).toHaveLength(1);
    expect(stores[0].toArray()[0].payload).toMatchObject({ start: 2, end: 5 });
  });
});

describe("replaceParagraphAnnotations with duplicates", () => {
  it("puts a note that has two copies back once", () => {
    const store = new Y.Doc().getArray<AnnotationEntry>("annotations");
    store.push([alice, other, bob]);
    const moved = entry(note(3, 6, "Mar"), "sig-moved");

    replaceParagraphAnnotations(store, [bob, other], [moved, other]);
    expect(store.toArray()).toEqual([moved, other]);
  });

  it("keeps the unchanged copy and drops the other", () => {
    const store = new Y.Doc().getArray<AnnotationEntry>("annotations");
    store.push([alice, other, bob]);
    const shifted = entry(note(6, 12, "climbs", "climbs"), "sig-shifted");

    replaceParagraphAnnotations(store, [bob, other], [bob, shifted]);
    expect(store.toArray()).toEqual([shifted, bob]);
  });
});
