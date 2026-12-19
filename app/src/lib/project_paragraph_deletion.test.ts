import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { mapParagraph } from "./project_document";
import { paragraphDeletion } from "./project_paragraph_deletion";

const paragraphs = (ids: string[]) => {
  const store = new Y.Doc().getArray<Y.Map<unknown>>("paragraphs");
  store.push(ids.map((id) => mapParagraph({ id, type: "action", text: `${id} text` })));
  return store.toArray();
};

describe("paragraphDeletion", () => {
  it("returns the paragraph, what it held and the one before it", () => {
    const deletion = paragraphDeletion(paragraphs(["a", "b"]), "b");
    expect(deletion?.previous).toBe("a");
    expect(deletion?.deleted).toEqual({ id: "b", type: "action", text: "b text" });
  });

  it("is null for a missing paragraph or the only one left", () => {
    expect(paragraphDeletion(paragraphs(["a", "b"]), "missing")).toBeNull();
    expect(paragraphDeletion(paragraphs(["a"]), "a")).toBeNull();
  });
});
