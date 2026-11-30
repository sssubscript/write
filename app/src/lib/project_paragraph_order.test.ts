import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  assignMissingOrderKeys,
  insertParagraphAt,
  orderedParagraphs,
  orderKeyBetween,
  orderKeysBetween,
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

describe("assignMissingOrderKeys", () => {
  it("keys every unkeyed paragraph without changing the reading order", () => {
    const store = storeWith([
      paragraph("x"),
      paragraph("a", "X"),
      paragraph("y"),
      paragraph("b", "V"),
      paragraph("z"),
    ]);
    const before = ids(store);
    expect(assignMissingOrderKeys(store)).toBe(3);
    expect(ids(store)).toEqual(before);
    expect(increasing(orderedParagraphs(store).map((entry) => String(entry.get("order"))))).toBe(
      true,
    );
    expect(assignMissingOrderKeys(store)).toBe(0);
  });

  it("gives every peer the same keys for the same unkeyed document", () => {
    const docs = [new Y.Doc(), new Y.Doc()];
    docs[0].getArray("paragraphs").push([paragraph("a"), paragraph("b")]);
    Y.applyUpdate(docs[1], Y.encodeStateAsUpdate(docs[0]));
    const stores = docs.map((doc) => doc.getArray<Y.Map<unknown>>("paragraphs"));
    for (const store of stores) assignMissingOrderKeys(store);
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
    const store = storeWith(withOrderKeys([paragraph("a"), paragraph("b"), paragraph("c")]));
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
