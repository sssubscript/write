import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  insertParagraphAt,
  orderedParagraphs,
  orderKeyBetween,
  orderKeysBetween,
  removeParagraph,
  repairParagraphOrder,
  setParagraphType,
  withOrderKeys,
} from "./project_paragraph_order";

const paragraph = (id: string, order?: string) => {
  const map = new Y.Map<unknown>();
  map.set("id", id);
  if (order !== undefined) map.set("order", order);
  return map;
};

const storeWith = (paragraphs: Y.Map<unknown>[]) => {
  const store = new Y.Doc().getArray<Y.Map<unknown>>("paragraphs");
  store.push(paragraphs);
  return store;
};

const ids = (store: Y.Array<Y.Map<unknown>>) =>
  orderedParagraphs(store).map((entry) => entry.get("id"));

const increasing = (keys: string[]) =>
  keys.every((key, index) => index === 0 || keys[index - 1] < key);

describe("orderKeyBetween", () => {
  it("returns a key strictly between its bounds", () => {
    for (const [lower, upper] of [
      [null, null],
      [null, "V"],
      ["V", null],
      ["V", "W"],
      ["V", "V1"],
      ["Vz", "W"],
      ["0001", "0002"],
    ] as const) {
      const key = orderKeyBetween(lower, upper);
      if (lower !== null) expect(key > lower).toBe(true);
      if (upper !== null) expect(key < upper).toBe(true);
      expect(key.endsWith("0")).toBe(false);
    }
  });

  it("returns a key after the lower bound when the bounds are out of order", () => {
    expect(orderKeyBetween("W", "V") > "W").toBe(true);
  });

  it("keeps generating keys when repeatedly inserting at the same spot", () => {
    let upper = "V";
    for (let count = 0; count < 200; count++) {
      const key = orderKeyBetween(null, upper);
      expect(key < upper).toBe(true);
      upper = key;
    }
  });
});

describe("orderKeysBetween", () => {
  it("returns short increasing keys inside the bounds", () => {
    const keys = orderKeysBetween("A", "B", 1000);
    expect(keys).toHaveLength(1000);
    expect(increasing(keys)).toBe(true);
    expect(keys[0] > "A" && keys[999] < "B").toBe(true);
    expect(Math.max(...keys.map((key) => key.length))).toBeLessThanOrEqual(4);
    expect(orderKeysBetween(null, null, 0)).toEqual([]);
  });
});

describe("orderedParagraphs", () => {
  it("reads unkeyed documents in array order", () => {
    expect(ids(storeWith([paragraph("a"), paragraph("b"), paragraph("c")]))).toEqual([
      "a",
      "b",
      "c",
    ]);
  });

  it("sorts by key and breaks ties by array position", () => {
    const store = storeWith([paragraph("a", "X"), paragraph("b", "V"), paragraph("c", "V")]);
    expect(ids(store)).toEqual(["b", "c", "a"]);
  });

  it("reads an unkeyed paragraph right after the keyed paragraph before it in the array", () => {
    const store = storeWith([paragraph("a", "X"), paragraph("new"), paragraph("b", "V")]);
    expect(ids(store)).toEqual(["b", "a", "new"]);
  });
});

describe("repairParagraphOrder", () => {
  it("keys every unkeyed paragraph without changing the reading order", () => {
    const store = storeWith([
      paragraph("x"),
      paragraph("a", "X"),
      paragraph("y"),
      paragraph("b", "V"),
      paragraph("z"),
    ]);
    const before = ids(store);
    expect(repairParagraphOrder(store)).toBeGreaterThan(0);
    expect(ids(store)).toEqual(before);
    expect(increasing(orderedParagraphs(store).map((entry) => String(entry.get("order"))))).toBe(
      true,
    );
    expect(repairParagraphOrder(store)).toBe(0);
  });

  it("gives every peer the same keys for the same unkeyed document", () => {
    const docs = [new Y.Doc(), new Y.Doc()];
    docs[0].getArray("paragraphs").push([paragraph("a"), paragraph("b")]);
    Y.applyUpdate(docs[1], Y.encodeStateAsUpdate(docs[0]));
    const stores = docs.map((doc) => doc.getArray<Y.Map<unknown>>("paragraphs"));
    for (const store of stores) repairParagraphOrder(store);
    Y.applyUpdate(docs[1], Y.encodeStateAsUpdate(docs[0]));
    Y.applyUpdate(docs[0], Y.encodeStateAsUpdate(docs[1]));
    expect(stores[0].map((entry) => entry.get("order"))).toEqual(
      stores[1].map((entry) => entry.get("order")),
    );
    expect(ids(stores[0])).toEqual(["a", "b"]);
  });
});

describe("insertParagraphAt", () => {
  it("inserts at a reading position after moves reordered the keys", () => {
    const store = storeWith(
      withOrderKeys(["a", "b", "c"].map((id) => ({ id, type: "action" as const, text: "" }))),
    );
    store.get(0).set("order", `${store.get(2).get("order")}V`);
    expect(ids(store)).toEqual(["b", "c", "a"]);
    insertParagraphAt(store, 0, paragraph("first"));
    insertParagraphAt(store, 2, paragraph("middle"));
    insertParagraphAt(store, 99, paragraph("last"));
    expect(ids(store)).toEqual(["first", "b", "middle", "c", "a", "last"]);
  });

  it("keys unkeyed paragraphs before inserting", () => {
    const store = storeWith([paragraph("a"), paragraph("b")]);
    insertParagraphAt(store, 1, paragraph("new"));
    expect(ids(store)).toEqual(["a", "new", "b"]);
    expect(store.toArray().every((entry) => typeof entry.get("order") === "string")).toBe(true);
  });
});

describe("scenes", () => {
  const scene = (...entries: [string, "scene-heading" | "action"][]) =>
    entries.map(([id, type]) => ({ id, type, text: id }));
  const sceneScript = scene(
    ["pre", "action"],
    ["s1", "scene-heading"],
    ["a1", "action"],
    ["a2", "action"],
    ["s2", "scene-heading"],
    ["b1", "action"],
  );
  const find = (store: Y.Array<Y.Map<unknown>>, id: string) =>
    store.toArray().find((entry) => entry.get("id") === id) as Y.Map<unknown>;

  it("scopes each paragraph to the scene heading before it", () => {
    const store = storeWith(withOrderKeys(sceneScript));
    expect(ids(store)).toEqual(["pre", "s1", "a1", "a2", "s2", "b1"]);
    expect(store.map((entry) => entry.get("scene") ?? null)).toEqual([
      "",
      null,
      "s1",
      "s1",
      null,
      "s2",
    ]);
    expect(repairParagraphOrder(store)).toBe(0);
  });

  it("reads a scene's paragraphs after its heading wherever the heading's key puts it", () => {
    const store = storeWith(withOrderKeys(sceneScript));
    find(store, "s1").set("order", `${find(store, "s2").get("order")}V`);
    expect(ids(store)).toEqual(["pre", "s2", "b1", "s1", "a1", "a2"]);
  });

  it("keeps scenes that share a key apart", () => {
    const store = storeWith(withOrderKeys(sceneScript));
    find(store, "s2").set("order", find(store, "s1").get("order"));
    expect(ids(store)).toEqual(["pre", "s1", "a1", "a2", "s2", "b1"]);
  });

  it("migrates whole-document keys from before scenes without changing the order", () => {
    const keys = orderKeysBetween(null, null, sceneScript.length);
    const store = storeWith(
      sceneScript.map((entry, index) => {
        const map = new Y.Map<unknown>();
        map.set("id", entry.id);
        map.set("type", entry.type);
        map.set("order", keys[index]);
        return map;
      }),
    );
    // A later paragraph keyed to read first, as a move under whole-document keys leaves it.
    store.get(5).set("order", orderKeyBetween(keys[1], keys[2]));
    const before = ids(store);
    expect(before).toEqual(["pre", "s1", "b1", "a1", "a2", "s2"]);
    repairParagraphOrder(store);
    expect(ids(store)).toEqual(before);
    expect(find(store, "b1").get("scene")).toBe("s1");
    expect(find(store, "a1").get("order")).toBe(keys[2]);
    expect(repairParagraphOrder(store)).toBe(0);
  });

  it("gives an inserted scene heading the rest of its scene", () => {
    const store = storeWith(withOrderKeys(sceneScript));
    const heading = new Y.Map<unknown>();
    insertParagraphAt(store, 3, heading);
    heading.set("id", "s9");
    setParagraphType(store, heading, "scene-heading");
    expect(ids(store)).toEqual(["pre", "s1", "a1", "s9", "a2", "s2", "b1"]);
    expect(find(store, "a2").get("scene")).toBe("s9");
    find(store, "s9").set("order", `${find(store, "s2").get("order")}V`);
    expect(ids(store)).toEqual(["pre", "s1", "a1", "s2", "b1", "s9", "a2"]);
  });

  it("joins a removed or retyped scene heading's paragraphs to the scene before it", () => {
    const removed = storeWith(withOrderKeys(sceneScript));
    removeParagraph(removed, find(removed, "s2"));
    expect(ids(removed)).toEqual(["pre", "s1", "a1", "a2", "b1"]);
    expect(find(removed, "b1").get("scene")).toBe("s1");

    const retyped = storeWith(withOrderKeys(sceneScript));
    setParagraphType(retyped, find(retyped, "s1"), "action");
    expect(ids(retyped)).toEqual(["pre", "s1", "a1", "a2", "s2", "b1"]);
    expect(retyped.map((entry) => entry.get("scene") ?? null).slice(0, 4)).toEqual([
      "",
      "",
      "",
      "",
    ]);
    expect(repairParagraphOrder(retyped)).toBe(0);
  });

  it("reads a paragraph whose scene heading a peer deleted next to it, then repairs it", () => {
    const docs = [new Y.Doc(), new Y.Doc()];
    docs[0].getArray<Y.Map<unknown>>("paragraphs").push(withOrderKeys(sceneScript));
    Y.applyUpdate(docs[1], Y.encodeStateAsUpdate(docs[0]));
    const [a, b] = docs.map((doc) => doc.getArray<Y.Map<unknown>>("paragraphs"));
    removeParagraph(a, find(a, "s2"));
    const added = new Y.Map<unknown>();
    insertParagraphAt(b, 6, added);
    added.set("id", "b2");
    Y.applyUpdate(docs[1], Y.encodeStateAsUpdate(docs[0]));
    Y.applyUpdate(docs[0], Y.encodeStateAsUpdate(docs[1]));
    expect(ids(a)).toEqual(ids(b));
    expect(ids(a)).toEqual(["pre", "s1", "a1", "a2", "b1", "b2"]);
    repairParagraphOrder(a);
    expect(ids(a)).toEqual(["pre", "s1", "a1", "a2", "b1", "b2"]);
    expect(find(a, "b2").get("scene")).toBe("s1");
  });
});
