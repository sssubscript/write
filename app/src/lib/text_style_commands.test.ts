import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { defaultConfig } from "./config";
import type { ScreenplayParagraph } from "./fdx";
import { digest, loadIdentity } from "./identity";
import { LocalProject } from "./project";
import { mapParagraph, readParagraph, yTextRangeHasStyle } from "./project_document";
import { formatInputStyle, styleShortcut, toggleSelectionStyle } from "./text_style_commands";

const opened: LocalProject[] = [];

const openProject = async (initialParagraphs: ScreenplayParagraph[]) => {
  const identity = await loadIdentity(defaultConfig);
  const project = await LocalProject.open(identity, defaultConfig, {
    projectId: `text-styles-${crypto.randomUUID()}`,
    initialParagraphs,
  });
  opened.push(project);
  return project;
};

const stylesOf = (project: LocalProject, id: string) =>
  project.snapshot().paragraphs.find((paragraph) => paragraph.id === id)?.styles;

const styleOperations = (project: LocalProject) =>
  project.snapshot().operations.filter(({ payload }) => payload.kind === "style");

const alone: ScreenplayParagraph = { id: "a", type: "action", text: "She is not alone." };
const partly: ScreenplayParagraph = {
  id: "b",
  type: "action",
  text: "Rain falls hard.",
  styles: [{ start: 5, end: 10, styles: ["bold", "italic"] }],
};

afterEach(() => {
  for (const project of opened.splice(0)) project.destroy();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  window.getSelection()?.removeAllRanges();
});

describe("toggling a style over text ranges", () => {
  it("adds a style to an unstyled range and removes it again", async () => {
    const project = await openProject([alone]);
    expect(project.toggleStyle([{ paragraphId: "a", start: 7, end: 10 }], "bold")).toBe(true);
    expect(stylesOf(project, "a")).toEqual([{ start: 7, end: 10, styles: ["bold"] }]);
    expect(project.toggleStyle([{ paragraphId: "a", start: 7, end: 10 }], "bold")).toBe(false);
    expect(stylesOf(project, "a")).toBeUndefined();
  });

  it.each(["bold", "italic", "underline"] as const)("toggles %s", async (style) => {
    const project = await openProject([alone]);
    project.toggleStyle([{ paragraphId: "a", start: 0, end: 3 }], style);
    expect(stylesOf(project, "a")).toEqual([{ start: 0, end: 3, styles: [style] }]);
  });

  it("styles all of a partly styled selection, then removes the style from all of it", async () => {
    const project = await openProject([partly]);
    const selection = [{ paragraphId: "b", start: 0, end: 10 }];
    expect(project.toggleStyle(selection, "bold")).toBe(true);
    expect(stylesOf(project, "b")).toEqual([
      { start: 0, end: 5, styles: ["bold"] },
      { start: 5, end: 10, styles: ["bold", "italic"] },
    ]);
    expect(project.toggleStyle(selection, "bold")).toBe(false);
    // Other styles on the selected text are kept.
    expect(stylesOf(project, "b")).toEqual([{ start: 5, end: 10, styles: ["italic"] }]);
  });

  it("treats a selection across paragraphs as one: on unless all of it already has the style", async () => {
    const project = await openProject([alone, partly]);
    const selection = [
      { paragraphId: "a", start: 11, end: 17 },
      { paragraphId: "b", start: 0, end: 10 },
    ];
    expect(project.toggleStyle(selection, "italic")).toBe(true);
    expect(stylesOf(project, "a")).toEqual([{ start: 11, end: 17, styles: ["italic"] }]);
    expect(stylesOf(project, "b")).toEqual([
      { start: 0, end: 5, styles: ["italic"] },
      { start: 5, end: 10, styles: ["bold", "italic"] },
    ]);
    expect(project.toggleStyle(selection, "italic")).toBe(false);
    expect(stylesOf(project, "a")).toBeUndefined();
    expect(stylesOf(project, "b")).toEqual([{ start: 5, end: 10, styles: ["bold"] }]);
  });

  it("does nothing for empty ranges or missing paragraphs", async () => {
    const project = await openProject([alone]);
    expect(project.toggleStyle([{ paragraphId: "a", start: 4, end: 4 }], "bold")).toBeNull();
    expect(project.toggleStyle([{ paragraphId: "gone", start: 0, end: 3 }], "bold")).toBeNull();
    expect(project.snapshot().canUndo).toBe(false);
    await project.flushPendingEdits();
    expect(styleOperations(project)).toEqual([]);
  });

  it("logs a signed style operation when a style is turned on and off (#493)", async () => {
    const project = await openProject([alone]);
    const range = { paragraphId: "a", start: 7, end: 10 };
    project.toggleStyle([range], "bold");
    project.toggleStyle([range], "bold");
    await project.flushPendingEdits();
    const bolded = [{ start: 7, end: 10, styles: ["bold"] }];
    const [on, off] = styleOperations(project);
    expect(on.signature).toEqual(expect.any(String));
    expect(on.payload).toMatchObject({
      kind: "style",
      paragraphId: "a",
      style: { start: 7, end: 10, style: "bold", on: true },
      before: await digest([]),
      after: await digest(bolded),
    });
    expect(off.payload).toMatchObject({
      kind: "style",
      paragraphId: "a",
      style: { start: 7, end: 10, style: "bold", on: false },
      before: await digest(bolded),
      after: await digest([]),
    });
  });

  it("logs one style operation per paragraph of a selection across paragraphs", async () => {
    const project = await openProject([alone, partly]);
    project.toggleStyle(
      [
        { paragraphId: "a", start: 11, end: 17 },
        { paragraphId: "b", start: 0, end: 10 },
      ],
      "underline",
    );
    await project.flushPendingEdits();
    expect(styleOperations(project).map(({ payload }) => payload.paragraphId)).toEqual(["a", "b"]);
    expect(styleOperations(project)[1].payload).toMatchObject({
      before: await digest(partly.styles),
      after: await digest(stylesOf(project, "b")),
    });
  });

  it("is one undo step of its own, separate from typing just before it", async () => {
    const project = await openProject([alone]);
    project.updateParagraph("a", "She is not alone!");
    project.toggleStyle(
      [
        { paragraphId: "a", start: 0, end: 3 },
        { paragraphId: "a", start: 11, end: 16 },
      ],
      "underline",
    );
    expect(project.undo()).toBe(true);
    expect(stylesOf(project, "a")).toBeUndefined();
    expect(project.snapshot().paragraphs[0].text).toBe("She is not alone!");
    expect(project.redo()).toBe(true);
    expect(stylesOf(project, "a")).toEqual([
      { start: 0, end: 3, styles: ["underline"] },
      { start: 11, end: 16, styles: ["underline"] },
    ]);
  });

  it("undoes removing a style from a partly styled selection", async () => {
    const project = await openProject([partly]);
    project.toggleStyle([{ paragraphId: "b", start: 5, end: 10 }], "bold");
    expect(stylesOf(project, "b")).toEqual([{ start: 5, end: 10, styles: ["italic"] }]);
    project.undo();
    expect(stylesOf(project, "b")).toEqual(partly.styles);
  });

  it("reaches a collaborator as one update", async () => {
    const project = await openProject([alone, partly]);
    const updates: Uint8Array[] = [];
    project.doc.on("update", (update: Uint8Array) => updates.push(update));
    project.toggleStyle(
      [
        { paragraphId: "a", start: 0, end: 3 },
        { paragraphId: "b", start: 0, end: 4 },
      ],
      "bold",
    );
    expect(updates).toHaveLength(1);
    const remote = new Y.Doc();
    Y.applyUpdate(remote, Y.encodeStateAsUpdate(project.doc));
    const paragraphs = remote.getArray<Y.Map<unknown>>("paragraphs").toArray().map(readParagraph);
    expect(paragraphs.find((paragraph) => paragraph.id === "a")?.styles).toEqual([
      { start: 0, end: 3, styles: ["bold"] },
    ]);
  });
});

describe("yTextRangeHasStyle", () => {
  const text = () => {
    const doc = new Y.Doc();
    doc.getArray<Y.Map<unknown>>("p").push([mapParagraph(partly)]);
    return doc.getArray<Y.Map<unknown>>("p").get(0).get("text") as Y.Text;
  };

  it("is true only when every character in the range has the style", () => {
    expect(yTextRangeHasStyle(text(), 5, 10, "bold")).toBe(true);
    expect(yTextRangeHasStyle(text(), 6, 8, "italic")).toBe(true);
    expect(yTextRangeHasStyle(text(), 4, 10, "bold")).toBe(false);
    expect(yTextRangeHasStyle(text(), 5, 11, "bold")).toBe(false);
    expect(yTextRangeHasStyle(text(), 5, 10, "underline")).toBe(false);
    expect(yTextRangeHasStyle(text(), 5, 5, "bold")).toBe(false);
    expect(yTextRangeHasStyle(text(), 5, 99, "bold")).toBe(false);
  });
});

describe("styleShortcut", () => {
  const key = (key: string, modifiers: Partial<KeyboardEvent> = {}) => ({
    key,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    ...modifiers,
  });

  it("maps Cmd+B, I and U on macOS and Ctrl+B, I and U elsewhere", () => {
    expect(styleShortcut(key("b", { metaKey: true }), true)).toBe("bold");
    expect(styleShortcut(key("I", { metaKey: true }), true)).toBe("italic");
    expect(styleShortcut(key("u", { metaKey: true }), true)).toBe("underline");
    expect(styleShortcut(key("b", { ctrlKey: true }), false)).toBe("bold");
    expect(styleShortcut(key("i", { ctrlKey: true }), false)).toBe("italic");
    expect(styleShortcut(key("u", { ctrlKey: true }), false)).toBe("underline");
  });

  it("leaves other keys and modifier combinations alone", () => {
    expect(styleShortcut(key("b", { ctrlKey: true }), true)).toBeNull();
    expect(styleShortcut(key("b", { metaKey: true }), false)).toBeNull();
    expect(styleShortcut(key("b", { metaKey: true, shiftKey: true }), true)).toBeNull();
    expect(styleShortcut(key("b", { metaKey: true, altKey: true }), true)).toBeNull();
    expect(styleShortcut(key("s", { metaKey: true }), true)).toBeNull();
    expect(styleShortcut(key("b"), true)).toBeNull();
  });
});

describe("formatInputStyle", () => {
  it("maps the browser's formatting commands, and marks other formatting as unsupported", () => {
    expect(formatInputStyle("formatBold")).toBe("bold");
    expect(formatInputStyle("formatItalic")).toBe("italic");
    expect(formatInputStyle("formatUnderline")).toBe("underline");
    expect(formatInputStyle("formatStrikeThrough")).toBeNull();
    expect(formatInputStyle("insertText")).toBeUndefined();
  });
});

describe("toggleSelectionStyle", () => {
  beforeEach(() => {
    // jsdom has no CSS.escape; the paragraph ids here need no escaping.
    vi.stubGlobal("CSS", { escape: (value: string) => value });
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callback(0);
      return 0;
    });
  });

  const renderParagraph = (paragraph: ScreenplayParagraph) => {
    const element = document.createElement("div");
    element.className = "paragraph-editor";
    element.dataset.paragraphId = paragraph.id;
    element.textContent = paragraph.text;
    document.body.append(element);
    return element;
  };

  it("styles the selected text across paragraphs and keeps a backward selection", async () => {
    const project = await openProject([alone, partly]);
    const first = renderParagraph(alone);
    const second = renderParagraph(partly);
    window.getSelection()!.setBaseAndExtent(second.firstChild!, 4, first.firstChild!, 11);

    expect(toggleSelectionStyle(project, project.snapshot().paragraphs, "bold")).toBe(true);
    expect(stylesOf(project, "a")).toEqual([{ start: 11, end: 17, styles: ["bold"] }]);
    expect(stylesOf(project, "b")).toEqual([
      { start: 0, end: 4, styles: ["bold"] },
      { start: 5, end: 10, styles: ["bold", "italic"] },
    ]);
    const selection = window.getSelection()!;
    expect([selection.anchorNode, selection.anchorOffset]).toEqual([second.firstChild, 4]);
    expect([selection.focusNode, selection.focusOffset]).toEqual([first.firstChild, 11]);
  });

  it("does nothing at a collapsed caret", async () => {
    const project = await openProject([alone]);
    const element = renderParagraph(alone);
    window.getSelection()!.collapse(element.firstChild!, 3);
    expect(toggleSelectionStyle(project, project.snapshot().paragraphs, "bold")).toBeNull();
    expect(stylesOf(project, "a")).toBeUndefined();
  });
});
