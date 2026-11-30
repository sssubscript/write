import { afterEach, describe, expect, it } from "vitest";
import { selectAllParagraphs, stepAcrossParagraphEdge } from "./caret";
import { crossParagraphSelection } from "./dom_selection";
import type { ScreenplayParagraph } from "./fdx";

// Two pages in one editing host, each paragraph with a non-editable type label like the app's.
const renderPages = (pages: string[][]) => {
  const root = document.createElement("div");
  root.contentEditable = "true";
  pages.forEach((texts, pageIndex) => {
    const page = document.createElement("section");
    texts.forEach((text, index) => {
      const paragraph = document.createElement("div");
      paragraph.className = "paragraph";
      paragraph.innerHTML = '<span contenteditable="false">Action</span>';
      const editor = document.createElement("div");
      editor.className = "paragraph-editor";
      editor.dataset.paragraphId = `p${pageIndex}-${index}`;
      editor.textContent = text;
      paragraph.append(editor);
      page.append(paragraph);
    });
    root.append(page);
  });
  document.body.append(root);
  return root;
};

const editor = (root: HTMLElement, text: string) =>
  [...root.querySelectorAll<HTMLElement>(".paragraph-editor")].find(
    (element) => element.textContent === text,
  )!;

const select = (anchor: Node, anchorOffset: number, focus = anchor, focusOffset = anchorOffset) =>
  window.getSelection()!.setBaseAndExtent(anchor, anchorOffset, focus, focusOffset);

const selectionState = () => {
  const selection = window.getSelection()!;
  const textOf = (node: Node | null) => node?.textContent;
  return {
    anchor: [textOf(selection.anchorNode), selection.anchorOffset],
    focus: [textOf(selection.focusNode), selection.focusOffset],
  };
};

afterEach(() => {
  document.body.replaceChildren();
  window.getSelection()?.removeAllRanges();
});

describe("stepAcrossParagraphEdge", () => {
  it("moves a caret at a paragraph's end to the start of the next page's first paragraph", () => {
    const root = renderPages([["Action 1", "Action 2"], ["Action 3"]]);
    select(editor(root, "Action 2").firstChild!, 8);
    expect(stepAcrossParagraphEdge(root, "forward", false)).toBe(true);
    expect(selectionState()).toEqual({ anchor: ["Action 3", 0], focus: ["Action 3", 0] });
  });

  it("moves a caret at a paragraph's start to the end of the previous paragraph", () => {
    const root = renderPages([["Action 1", "Action 2"], ["Action 3"]]);
    select(editor(root, "Action 3").firstChild!, 0);
    expect(stepAcrossParagraphEdge(root, "backward", false)).toBe(true);
    expect(selectionState()).toEqual({ anchor: ["Action 2", 8], focus: ["Action 2", 8] });
  });

  it("extends the selection's focus and keeps its anchor", () => {
    const root = renderPages([["Action 1"], ["Action 2"]]);
    const first = editor(root, "Action 1").firstChild!;
    select(first, 2, first, 8);
    expect(stepAcrossParagraphEdge(root, "forward", true)).toBe(true);
    expect(selectionState()).toEqual({ anchor: ["Action 1", 2], focus: ["Action 2", 0] });
  });

  it("steps into and out of an empty paragraph", () => {
    const root = renderPages([["Action 1", ""], ["Action 2"]]);
    const empty = editor(root, "");
    select(editor(root, "Action 1").firstChild!, 8);
    expect(stepAcrossParagraphEdge(root, "forward", false)).toBe(true);
    expect(window.getSelection()!.focusNode).toBe(empty);
    expect(stepAcrossParagraphEdge(root, "forward", false)).toBe(true);
    expect(selectionState().focus).toEqual(["Action 2", 0]);
  });

  it("leaves the caret to the browser away from a paragraph edge", () => {
    const root = renderPages([["Action 1"], ["Action 2"]]);
    const first = editor(root, "Action 1").firstChild!;
    select(first, 3);
    expect(stepAcrossParagraphEdge(root, "forward", false)).toBe(false);
    expect(stepAcrossParagraphEdge(root, "backward", false)).toBe(false);
    expect(selectionState().focus).toEqual(["Action 1", 3]);
  });

  it("leaves a non-collapsed selection to the browser unless it is being extended", () => {
    const root = renderPages([["Action 1"], ["Action 2"]]);
    const first = editor(root, "Action 1").firstChild!;
    select(first, 0, first, 8);
    expect(stepAcrossParagraphEdge(root, "forward", false)).toBe(false);
  });

  it("does nothing past the first or last paragraph or outside the root", () => {
    const root = renderPages([["Action 1"], ["Action 2"]]);
    select(editor(root, "Action 1").firstChild!, 0);
    expect(stepAcrossParagraphEdge(root, "backward", false)).toBe(false);
    select(editor(root, "Action 2").firstChild!, 8);
    expect(stepAcrossParagraphEdge(root, "forward", false)).toBe(false);

    const other = renderPages([["Elsewhere"]]);
    select(editor(other, "Elsewhere").firstChild!, 9);
    expect(stepAcrossParagraphEdge(root, "forward", false)).toBe(false);
    window.getSelection()!.removeAllRanges();
    expect(stepAcrossParagraphEdge(root, "forward", false)).toBe(false);
  });
});

describe("selectAllParagraphs", () => {
  it("selects every paragraph on every page as one cross-paragraph selection", () => {
    const root = renderPages([["Action 1", "Action 2"], ["Action 3"]]);
    select(editor(root, "Action 2").firstChild!, 3);
    expect(selectAllParagraphs(root)).toBe(true);
    const paragraphs = [...root.querySelectorAll<HTMLElement>(".paragraph-editor")].map(
      (element) =>
        ({
          id: element.dataset.paragraphId,
          type: "action",
          text: element.textContent,
        }) as ScreenplayParagraph,
    );
    expect(crossParagraphSelection(paragraphs)).toEqual({
      startIndex: 0,
      endIndex: 2,
      startOffset: 0,
      endOffset: 8,
    });
  });

  it("does nothing in a host without paragraphs", () => {
    const root = renderPages([[]]);
    expect(selectAllParagraphs(root)).toBe(false);
  });
});
