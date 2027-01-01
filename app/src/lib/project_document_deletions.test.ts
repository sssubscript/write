import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { anchorDeletedRuns, readDeletedRuns, writeDeletedRuns } from "./project_document_deletions";

// A map outside a document reads as empty, so every paragraph here is added to one.
const storedParagraph = () => {
  const paragraph = new Y.Map<unknown>();
  new Y.Doc().getArray<Y.Map<unknown>>("paragraphs").push([paragraph]);
  return paragraph;
};

const paragraphInDocument = (text: string) => {
  const paragraph = storedParagraph();
  const shared = new Y.Text();
  paragraph.set("text", shared);
  shared.insert(0, text);
  return { paragraph, shared };
};

describe("stored deleted runs", () => {
  it("ignores stored entries that are not well-formed deletions", () => {
    const paragraph = storedParagraph();
    paragraph.set("text", "Hello there");
    paragraph.set("deletions", [
      null,
      "gone",
      { at: 1, text: "", revision: "1" },
      { at: 1, text: 5, revision: "1" },
      { at: 1, text: "old", revision: 1 },
      { at: "1", text: "old", revision: "1" },
      { at: 5, text: "kept", revision: "2" },
    ]);
    expect(readDeletedRuns(paragraph)).toEqual([{ at: 5, text: "kept", revision: "2" }]);
  });

  it("reads nothing when the stored value is not a list", () => {
    const paragraph = storedParagraph();
    paragraph.set("deletions", { at: 0, text: "old", revision: "1" });
    expect(readDeletedRuns(paragraph)).toEqual([]);
  });

  it("clamps unanchored offsets to the paragraph's text", () => {
    const paragraph = storedParagraph();
    paragraph.set("text", "Hello");
    paragraph.set("deletions", [
      { at: 40, text: "late", revision: "1" },
      { at: -3, text: "early", revision: "1" },
    ]);
    expect(readDeletedRuns(paragraph)).toEqual([
      { at: 0, text: "early", revision: "1" },
      { at: 5, text: "late", revision: "1" },
    ]);
  });

  it("anchors runs in a document's text so they follow later edits", () => {
    const { paragraph, shared } = paragraphInDocument("Hello world");
    writeDeletedRuns(paragraph, [{ at: 6, text: "big ", revision: "1" }]);
    shared.insert(0, "Oh, ");
    expect(readDeletedRuns(paragraph)).toEqual([{ at: 10, text: "big ", revision: "1" }]);
  });

  it("anchors runs stored before the paragraph joined a document, keeping anchored ones", () => {
    const { paragraph, shared } = paragraphInDocument("Hello world");
    paragraph.set("deletions", [{ at: 6, text: "big ", revision: "1" }]);
    anchorDeletedRuns([paragraph]);
    const [anchored] = paragraph.get("deletions") as { anchor?: unknown }[];
    expect(anchored.anchor).toBeDefined();
    anchorDeletedRuns([paragraph]);
    expect((paragraph.get("deletions") as { anchor?: unknown }[])[0].anchor).toEqual(
      anchored.anchor,
    );
    shared.insert(0, ">");
    expect(readDeletedRuns(paragraph)).toEqual([{ at: 7, text: "big ", revision: "1" }]);
  });

  it("drops anchored runs whose anchor no longer points into the paragraph's text", () => {
    const { paragraph } = paragraphInDocument("Hello world");
    writeDeletedRuns(paragraph, [{ at: 6, text: "big ", revision: "1" }]);
    const stored = paragraph.get("deletions");
    const other = storedParagraph();
    other.set("text", "plain");
    other.set("deletions", stored);
    expect(readDeletedRuns(other)).toEqual([]);
    const replaced = new Y.Text();
    paragraph.set("text", replaced);
    replaced.insert(0, "New text");
    expect(readDeletedRuns(paragraph)).toEqual([]);
  });

  it("clears stored runs when none with text are written", () => {
    const paragraph = storedParagraph();
    writeDeletedRuns(paragraph, [{ at: 0, text: "old", revision: "1" }]);
    expect(paragraph.has("deletions")).toBe(true);
    writeDeletedRuns(paragraph, [{ at: 0, text: "", revision: "1" }]);
    expect(paragraph.has("deletions")).toBe(false);
    writeDeletedRuns(paragraph);
    expect(paragraph.has("deletions")).toBe(false);
  });
});
