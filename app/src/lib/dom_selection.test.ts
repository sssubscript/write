import { afterEach, describe, expect, it } from "vitest";
import {
  crossParagraphSelection,
  paragraphEditorSelector,
  selectedParagraphRanges,
} from "./dom_selection";
import type { ScreenplayParagraph } from "./fdx";

const paragraphs: ScreenplayParagraph[] = [1, 2, 3].map((number) => ({
  id: `p${number}`,
  type: "action",
  text: `Action ${number}`,
}));

// Renders a page the way Write mode does: an editable root holding one wrapper per paragraph,
// each with an element-type control before its paragraph editor.
const renderPage = () => {
  const root = document.createElement("div");
  root.className = "screenplay-editable";
  root.contentEditable = "true";
  for (const paragraph of paragraphs) {
    const wrapper = document.createElement("div");
    wrapper.className = "paragraph paragraph-action";
    const select = document.createElement("select");
    const editor = document.createElement("div");
    editor.className = "paragraph-editor";
    editor.dataset.paragraphId = paragraph.id;
    editor.textContent = paragraph.text;
    wrapper.append(select, editor);
    root.append(wrapper);
  }
  document.body.append(root);
  const editors = [...root.querySelectorAll<HTMLElement>(".paragraph-editor")];
  return { root, wrappers: [...root.children] as HTMLElement[], editors };
};

const select = (startNode: Node, startOffset: number, endNode: Node, endOffset: number) => {
  const range = document.createRange();
  range.setStart(startNode, startOffset);
  range.setEnd(endNode, endOffset);
  window.getSelection()!.removeAllRanges();
  window.getSelection()!.addRange(range);
};

afterEach(() => {
  document.body.replaceChildren();
  window.getSelection()!.removeAllRanges();
});

describe("crossParagraphSelection", () => {
  it("spans from one paragraph editor's text into a later one's", () => {
    const { editors } = renderPage();
    select(editors[0].firstChild!, 2, editors[2].firstChild!, 4);
    expect(crossParagraphSelection(paragraphs)).toEqual({
      startIndex: 0,
      endIndex: 2,
      startOffset: 2,
      endOffset: 4,
    });
  });

  it("leaves a selection inside one paragraph editor to the browser", () => {
    const { editors } = renderPage();
    select(editors[1].firstChild!, 1, editors[1].firstChild!, 4);
    expect(crossParagraphSelection(paragraphs)).toBeNull();
  });

  it("starts at the first covered paragraph when the range starts on its wrapper", () => {
    const { wrappers, editors } = renderPage();
    // Select All in Chromium starts the range between the type control and the editor.
    select(wrappers[0], 1, editors[2].firstChild!, "Action 3".length);
    expect(crossParagraphSelection(paragraphs)).toEqual({
      startIndex: 0,
      endIndex: 2,
      startOffset: 0,
      endOffset: 8,
    });
  });

  it("covers every paragraph when the range spans the editable root", () => {
    const { root } = renderPage();
    select(root, 0, root, root.childNodes.length);
    expect(crossParagraphSelection(paragraphs)).toEqual({
      startIndex: 0,
      endIndex: 2,
      startOffset: 0,
      endOffset: 8,
    });
  });

  it("ends at the last covered paragraph when the range ends on a later wrapper", () => {
    const { wrappers, editors } = renderPage();
    select(editors[0].firstChild!, 3, wrappers[2], 1);
    expect(crossParagraphSelection(paragraphs)).toEqual({
      startIndex: 0,
      endIndex: 1,
      startOffset: 3,
      endOffset: 8,
    });
  });

  it("handles Select All on a page with a single paragraph", () => {
    const { wrappers, editors } = renderPage();
    wrappers[1].remove();
    wrappers[2].remove();
    select(wrappers[0], 1, editors[0].firstChild!, "Action 1".length);
    expect(crossParagraphSelection(paragraphs)).toEqual({
      startIndex: 0,
      endIndex: 0,
      startOffset: 0,
      endOffset: 8,
    });
  });
});

describe("selectedParagraphRanges", () => {
  it("copies every paragraph's full text after Select All", () => {
    const { wrappers, editors } = renderPage();
    select(wrappers[0], 1, editors[2].firstChild!, "Action 3".length);
    expect(
      selectedParagraphRanges(paragraphEditorSelector, paragraphs).map(
        ({ paragraph, start, end }) => paragraph.text.slice(start, end),
      ),
    ).toEqual(["Action 1", "Action 2", "Action 3"]);
  });
});
