import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import type { ScreenplayParagraph } from "./fdx";
import {
  carryJoinedRevisions,
  mapParagraph,
  readParagraph,
  updateYText,
  writeRevisionRuns,
} from "./project_document";

const store = (paragraphs: ScreenplayParagraph[]) => {
  const paragraphStore = new Y.Doc().getArray<Y.Map<unknown>>("paragraphs");
  paragraphStore.push(paragraphs.map(mapParagraph));
  return paragraphStore.toArray();
};

describe("revised runs in the shared document", () => {
  it("keeps revised runs alongside styles", () => {
    const [map] = store([
      {
        id: "p1",
        type: "action",
        text: "Pink blue.",
        styles: [{ start: 0, end: 4, styles: ["bold"] }],
        revisions: [{ start: 0, end: 10, revision: "2" }],
      },
    ]);
    expect(readParagraph(map)).toMatchObject({
      styles: [{ start: 0, end: 4, styles: ["bold"] }],
      revisions: [{ start: 0, end: 10, revision: "2" }],
    });
  });

  it("rewrites revised runs in place and clears them", () => {
    const [map] = store([
      {
        id: "p1",
        type: "action",
        text: "Pink blue.",
        revisions: [{ start: 0, end: 4, revision: "1" }],
      },
    ]);
    const text = map.get("text") as Y.Text;
    writeRevisionRuns(text, [{ start: 5, end: 40, revision: "2" }]);
    expect(readParagraph(map).revisions).toEqual([{ start: 5, end: 10, revision: "2" }]);
    writeRevisionRuns(text, []);
    expect(readParagraph(map)).not.toHaveProperty("revisions");
  });

  it("gives text joined into a paragraph the revisions it had before the join", () => {
    const [first, second] = store([
      {
        id: "a",
        type: "action",
        text: "Revised",
        revisions: [{ start: 0, end: 7, revision: "1" }],
      },
      {
        id: "b",
        type: "action",
        text: "plain then blue",
        revisions: [{ start: 11, end: 15, revision: "2" }],
      },
    ]);
    // Joining appends the second paragraph's text, which first inherits the revised formatting.
    updateYText(first.get("text") as Y.Text, "Revisedplain then blue");
    expect(readParagraph(first).revisions).toEqual([{ start: 0, end: 22, revision: "1" }]);
    carryJoinedRevisions(first, second, { keptFrom: 0, offset: 7 });
    expect(readParagraph(first).revisions).toEqual([
      { start: 0, end: 7, revision: "1" },
      { start: 18, end: 22, revision: "2" },
    ]);
  });
});
