import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { digest } from "./identity";
import { insertionIndex, insertOperations, withNewIds } from "./project_paragraph_insertion";

const paragraphs = (ids: string[]) => {
  const doc = new Y.Doc();
  const store = doc.getArray<Y.Map<unknown>>("paragraphs");
  store.push(ids.map((id) => new Y.Map<unknown>([["id", id]])));
  return store.toArray();
};

describe("insertionIndex", () => {
  const ordered = paragraphs(["a", "b", "c"]);

  it("places before or after the paragraph with offset 0 or 1", () => {
    expect(insertionIndex(ordered, "b", 0)).toBe(1);
    expect(insertionIndex(ordered, "b", 1)).toBe(2);
  });

  it("places at the end when the paragraph is missing", () => {
    expect(insertionIndex(ordered, "missing", 0)).toBe(3);
    expect(insertionIndex(ordered, "missing", 1)).toBe(3);
  });
});

describe("withNewIds", () => {
  it("gives every paragraph its own fresh id and keeps its content", () => {
    const fresh = withNewIds([
      { type: "action", text: "One." },
      { type: "dialogue", text: "Two." },
    ]);
    expect(fresh.map(({ type, text }) => ({ type, text }))).toEqual([
      { type: "action", text: "One." },
      { type: "dialogue", text: "Two." },
    ]);
    expect(new Set(fresh.map(({ id }) => id)).size).toBe(2);
  });
});

describe("insertOperations", () => {
  it("logs each paragraph as an insert after the one before it", async () => {
    const inserted = [
      { id: "n1", type: "action" as const, text: "One." },
      { id: "n2", type: "action" as const, text: "Two." },
    ];
    const operations = await insertOperations("a", inserted, "2026-12-18T00:00:00.000Z");
    expect(
      operations.map(({ kind, paragraphId, createdAt }) => [kind, paragraphId, createdAt]),
    ).toEqual([
      ["insert", "n1", "2026-12-18T00:00:00.000Z"],
      ["insert", "n2", "2026-12-18T00:00:00.000Z"],
    ]);
    expect(operations[0].after).toBe(await digest({ afterId: "a", paragraph: inserted[0] }));
    expect(operations[1].after).toBe(await digest({ afterId: "n1", paragraph: inserted[1] }));
  });
});
