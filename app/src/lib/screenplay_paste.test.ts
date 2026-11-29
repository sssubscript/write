import { describe, expect, it } from "vitest";
import type { ParagraphType, ScreenplayParagraph } from "./fdx";
import { type PasteProject, pasteIntoParagraph } from "./screenplay_paste";

const fakeProject = (initial: ScreenplayParagraph[]) => {
  const paragraphs = initial.map((paragraph) => ({ ...paragraph }));
  let nextId = 0;
  const find = (id: string) => paragraphs.find((paragraph) => paragraph.id === id)!;
  const project: PasteProject = {
    updateParagraph: (id, text) => {
      find(id).text = text;
    },
    commitParagraph: async () => undefined,
    changeParagraphType: async (id, type) => {
      find(id).type = type;
    },
    insertParagraph: async (afterId, type: ParagraphType) => {
      const paragraph = { id: `new-${(nextId += 1)}`, type, text: "" };
      paragraphs.splice(paragraphs.indexOf(find(afterId)) + 1, 0, paragraph);
      return paragraph.id;
    },
  };
  return { project, paragraphs };
};

const rain: ScreenplayParagraph = { id: "p3", type: "action", text: "Rain falls." };

describe("pasteIntoParagraph", () => {
  it("inserts plain text at the selection, keeping line breaks", async () => {
    const { project, paragraphs } = fakeProject([rain]);
    const caret = await pasteIntoParagraph(project, rain, 5, 10, [{ text: "snow\nfell" }]);
    expect(paragraphs).toEqual([{ ...rain, text: "Rain snow\nfell." }]);
    expect(caret).toEqual({ paragraphId: "p3", offset: 14 });
  });

  it("adds copied paragraphs pasted at the end of an element as new typed elements", async () => {
    const { project, paragraphs } = fakeProject([rain]);
    const caret = await pasteIntoParagraph(project, rain, 11, 11, [
      { type: "scene-heading", text: "INT. HOUSE - DAY" },
      { type: "action", text: "Mara walks in." },
      { type: "character", text: "MARA" },
    ]);
    expect(paragraphs).toEqual([
      rain,
      { id: "new-1", type: "scene-heading", text: "INT. HOUSE - DAY" },
      { id: "new-2", type: "action", text: "Mara walks in." },
      { id: "new-3", type: "character", text: "MARA" },
    ]);
    expect(caret).toEqual({ paragraphId: "new-3", offset: 4 });
  });

  it("joins one copied paragraph pasted at the end of an element", async () => {
    const { project, paragraphs } = fakeProject([rain]);
    await pasteIntoParagraph(project, rain, 11, 11, [{ type: "character", text: " MARA" }]);
    expect(paragraphs).toEqual([{ ...rain, text: "Rain falls. MARA" }]);
  });

  it("moves the text after the selection to the end of the last pasted element", async () => {
    const { project, paragraphs } = fakeProject([rain]);
    await pasteIntoParagraph(project, rain, 4, 4, [
      { type: "action", text: "!" },
      { type: "character", text: "MARA" },
    ]);
    expect(paragraphs.map(({ text }) => text)).toEqual(["Rain!", "MARA falls."]);
  });

  it("gives an empty element the type of the first pasted paragraph", async () => {
    const empty: ScreenplayParagraph = { id: "p1", type: "action", text: "" };
    const { project, paragraphs } = fakeProject([empty]);
    await pasteIntoParagraph(project, empty, 0, 0, [
      { type: "scene-heading", text: "INT. HOUSE - DAY" },
      { type: "action", text: "Mara walks in." },
    ]);
    expect(paragraphs).toEqual([
      { id: "p1", type: "scene-heading", text: "INT. HOUSE - DAY" },
      { id: "new-1", type: "action", text: "Mara walks in." },
    ]);
  });

  it("deletes the selection when nothing is pasted", async () => {
    const { project, paragraphs } = fakeProject([rain]);
    const caret = await pasteIntoParagraph(project, rain, 0, 5, []);
    expect(paragraphs[0].text).toBe("falls.");
    expect(caret).toEqual({ paragraphId: "p3", offset: 0 });
  });
});
