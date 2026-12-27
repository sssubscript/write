import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ScreenplayParagraph } from "./fdx";
import { editsBeyondOneParagraph, guardNativeEdit, revertNativeHistoryInput } from "./native_edits";
import type { LocalProject } from "./project";
import type { ScreenplayEditing } from "./screenplay_editing";

const paragraphs: ScreenplayParagraph[] = [
  { id: "p1", type: "scene-heading", text: "INT. HOUSE - DAY" },
  { id: "p2", type: "action", text: "Mara walks in." },
];

// Renders the paragraphs inside one editing host, as Write mode does, and returns their text nodes.
const renderParagraphs = () => {
  const host = document.createElement("div");
  host.contentEditable = "true";
  for (const paragraph of paragraphs) {
    const wrapper = document.createElement("div");
    wrapper.className = "paragraph";
    const editor = document.createElement("div");
    editor.className = "paragraph-editor";
    editor.dataset.paragraphId = paragraph.id;
    editor.textContent = paragraph.text;
    wrapper.append(editor);
    host.append(wrapper);
  }
  document.body.append(host);
  return [...host.querySelectorAll(".paragraph-editor")].map((editor) => editor.firstChild as Text);
};

const rangeOver = (start: [Node, number], end: [Node, number]) => {
  const range = document.createRange();
  range.setStart(...start);
  range.setEnd(...end);
  return range;
};

const beforeInput = (inputType: string, ranges: Range[], data: string | null = null) => {
  const event = {
    inputType,
    data,
    dataTransfer: null,
    getTargetRanges: () => ranges.map((range) => new StaticRange(range)),
    preventDefault: vi.fn(),
  };
  return event as unknown as InputEvent & { preventDefault: ReturnType<typeof vi.fn> };
};

const editing = () => {
  const project = {
    updateParagraph: vi.fn(),
    deleteParagraph: vi.fn(async () => undefined),
    joinParagraph: vi.fn(async () => undefined),
    asOneUpdate: <T>(edit: () => T) => edit(),
    undo: vi.fn(),
    redo: vi.fn(),
  };
  const target: ScreenplayEditing = {
    project: project as unknown as LocalProject,
    paragraphs,
    pendingCaret: { current: null },
    focusParagraph: vi.fn(),
  };
  return { target, project };
};

beforeEach(() => {
  // jsdom has no CSS.escape; the paragraph ids here need no escaping.
  vi.stubGlobal("CSS", { escape: (value: string) => value });
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  window.getSelection()?.removeAllRanges();
});

describe("editsBeyondOneParagraph", () => {
  it("allows an edit inside one paragraph", () => {
    const [heading] = renderParagraphs();
    expect(editsBeyondOneParagraph([rangeOver([heading, 0], [heading, 4])])).toBe(false);
  });

  it("flags an edit that spans paragraphs or lies outside every paragraph", () => {
    const [heading, action] = renderParagraphs();
    expect(editsBeyondOneParagraph([rangeOver([heading, 4], [action, 4])])).toBe(true);
    expect(editsBeyondOneParagraph([rangeOver([document.body, 0], [document.body, 1])])).toBe(true);
  });
});

describe("guardNativeEdit", () => {
  it("leaves an edit inside one paragraph to the browser", () => {
    const [heading] = renderParagraphs();
    const { target, project } = editing();
    const event = beforeInput("insertText", [rangeOver([heading, 4], [heading, 4])], "X");
    guardNativeEdit(event, target);
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(project.updateParagraph).not.toHaveBeenCalled();
  });

  it("applies a deletion across paragraphs to the document instead of the page", async () => {
    const [heading, action] = renderParagraphs();
    const { target, project } = editing();
    const event = beforeInput("deleteContentBackward", [rangeOver([heading, 4], [action, 4])]);
    guardNativeEdit(event, target);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(project.joinParagraph).toHaveBeenCalledWith(
      "p1",
      "INT. walks in.",
      {
        paragraphId: "p2",
        keptFrom: 4,
        offset: 4,
      },
      { start: 4, end: 16 },
    );
  });

  it("joins paragraphs when Backspace at a paragraph's start targets the break before it", () => {
    const [heading, action] = renderParagraphs();
    const { target, project } = editing();
    window.getSelection()?.addRange(rangeOver([action, 0], [action, 0]));
    const event = beforeInput("deleteContentBackward", [
      rangeOver([heading, heading.length], [action, 0]),
    ]);
    guardNativeEdit(event, target);
    expect(project.joinParagraph).toHaveBeenCalledWith(
      "p1",
      "INT. HOUSE - DAYMara walks in.",
      {
        paragraphId: "p2",
        keptFrom: 0,
        offset: 16,
      },
      { start: 16, end: 16 },
    );
  });

  it("types replacement text over paragraphs through the document", () => {
    const [heading, action] = renderParagraphs();
    const { target, project } = editing();
    const event = beforeInput("insertText", [rangeOver([heading, 4], [action, 4])], "X");
    guardNativeEdit(event, target);
    expect(project.joinParagraph).toHaveBeenCalledWith(
      "p1",
      "INT.X walks in.",
      {
        paragraphId: "p2",
        keptFrom: 4,
        offset: 5,
      },
      { start: 4, end: 16 },
    );
  });

  it("cancels any other edit across paragraphs without changing the document", () => {
    const [heading, action] = renderParagraphs();
    const { target, project } = editing();
    const event = beforeInput("formatBold", [rangeOver([heading, 4], [action, 4])]);
    guardNativeEdit(event, target);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(project.updateParagraph).not.toHaveBeenCalled();
  });

  it("falls back to the selection when the edit reports no target ranges", () => {
    const [heading, action] = renderParagraphs();
    const { target, project } = editing();
    window.getSelection()?.addRange(rangeOver([heading, 4], [action, 4]));
    guardNativeEdit(beforeInput("deleteContent", []), target);
    expect(project.joinParagraph).toHaveBeenCalledWith(
      "p1",
      "INT. walks in.",
      {
        paragraphId: "p2",
        keptFrom: 4,
        offset: 4,
      },
      { start: 4, end: 16 },
    );
  });

  it.each([
    ["historyUndo", "undo"],
    ["historyRedo", "redo"],
  ] as const)("runs the document's %s history instead of the browser's", (inputType, action) => {
    const [heading] = renderParagraphs();
    const { target, project } = editing();
    const event = beforeInput(inputType, [rangeOver([heading, 4], [heading, 4])]);
    guardNativeEdit(event, target);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(project[action]).toHaveBeenCalledOnce();
    expect(project.updateParagraph).not.toHaveBeenCalled();
  });

  it("cancels the browser's undo without a document to undo", () => {
    const event = beforeInput("historyUndo", []);
    guardNativeEdit(event, null);
    expect(event.preventDefault).toHaveBeenCalled();
  });
});

describe("revertNativeHistoryInput", () => {
  const input = (inputType: string) => ({ inputType }) as InputEvent;
  const hostOf = (text: Text) =>
    text.parentElement?.closest(".paragraph")?.parentElement as HTMLElement;

  it("restores the page and runs the document's history after the browser's own undo", () => {
    const [heading, action] = renderParagraphs();
    const host = hostOf(heading);
    heading.data = "INT. HOUSE - DA";
    const { target, project } = editing();
    expect(revertNativeHistoryInput(input("historyUndo"), host, target)).toBe(true);
    expect(host.querySelector('[data-paragraph-id="p1"]')?.textContent).toBe("INT. HOUSE - DAY");
    expect(action.parentElement?.textContent).toBe("Mara walks in.");
    expect(project.undo).toHaveBeenCalledOnce();
    expect(project.updateParagraph).not.toHaveBeenCalled();
  });

  it("runs the document's redo after the browser's own redo", () => {
    const [heading] = renderParagraphs();
    const host = hostOf(heading);
    const { target, project } = editing();
    expect(revertNativeHistoryInput(input("historyRedo"), host, target)).toBe(true);
    expect(project.redo).toHaveBeenCalledOnce();
  });

  it("leaves other input to be synced", () => {
    const [heading] = renderParagraphs();
    const host = hostOf(heading);
    const { target, project } = editing();
    expect(revertNativeHistoryInput(input("insertText"), host, target)).toBe(false);
    expect(project.undo).not.toHaveBeenCalled();
  });
});
