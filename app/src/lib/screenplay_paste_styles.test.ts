import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultConfig } from "./config";
import type { ScreenplayParagraph } from "./fdx";
import { loadIdentity } from "./identity";
import { LocalProject } from "./project";
import {
  copyScreenplaySelection,
  cutScreenplaySelection,
  pasteClipboard,
} from "./screenplay_editing";

const opened: LocalProject[] = [];

const styledLine: ScreenplayParagraph = {
  id: "line",
  type: "action",
  text: "She is not alone.",
  styles: [{ start: 11, end: 16, styles: ["bold"] }],
};

const openProject = async (initialParagraphs: ScreenplayParagraph[]) => {
  const identity = await loadIdentity(defaultConfig);
  const project = await LocalProject.open(identity, defaultConfig, {
    projectId: `paste-styles-${crypto.randomUUID()}`,
    initialParagraphs,
  });
  opened.push(project);
  return project;
};

const renderParagraph = (paragraph: ScreenplayParagraph) => {
  const element = document.createElement("div");
  element.className = "paragraph-editor";
  element.dataset.paragraphId = paragraph.id;
  element.contentEditable = "true";
  element.textContent = paragraph.text;
  document.body.append(element);
  return element;
};

const select = (element: HTMLElement, start: number, end = start) =>
  window.getSelection()!.setBaseAndExtent(element.firstChild!, start, element.firstChild!, end);

// A clipboard event over a fake clipboard; `data` holds what a copy or cut puts on it.
const clipboardEvent = (target: HTMLElement, data: Record<string, string> = {}) =>
  ({
    target,
    preventDefault: vi.fn(),
    clipboardData: {
      getData: (type: string) => data[type] ?? "",
      setData: (type: string, value: string) => {
        data[type] = value;
      },
    },
  }) as unknown as React.ClipboardEvent<HTMLDivElement>;

const editingOf = (project: LocalProject) => ({
  project,
  paragraphs: project.snapshot().paragraphs,
  pendingCaret: { current: null },
  focusParagraph: vi.fn(),
});

const paragraphs = (project: LocalProject) =>
  project.snapshot().paragraphs.map(({ type, text, styles }) => ({ type, text, styles }));

beforeEach(() => {
  // jsdom has no CSS.escape; the paragraph ids here need no escaping.
  vi.stubGlobal("CSS", { escape: (value: string) => value });
});

afterEach(() => {
  for (const project of opened.splice(0)) project.destroy();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  window.getSelection()!.removeAllRanges();
});

describe("cutting and pasting styled text within Write", () => {
  it("cuts styled text within a paragraph and pastes it back with its styles", async () => {
    const project = await openProject([styledLine]);
    const element = renderParagraph(styledLine);
    select(element, 7, 16);
    const clipboard: Record<string, string> = {};
    const cut = clipboardEvent(element, clipboard);

    cutScreenplaySelection(cut, editingOf(project));

    expect(cut.preventDefault).toHaveBeenCalled();
    expect(clipboard["text/plain"]).toBe("not alone");
    expect(paragraphs(project)).toEqual([{ type: "action", text: "She is .", styles: undefined }]);

    element.textContent = "She is .";
    select(element, 7);
    await pasteClipboard(clipboardEvent(element, clipboard), editingOf(project));
    await project.flushPendingEdits();
    expect(paragraphs(project)).toEqual([
      { type: "action", text: "She is not alone.", styles: styledLine.styles },
    ]);
  });

  it("pastes plain text copied from Write as plain, not in the styles before the caret", async () => {
    const project = await openProject([styledLine]);
    const element = renderParagraph(styledLine);
    const clipboard: Record<string, string> = {};
    select(element, 0, 4);
    cutScreenplaySelection(clipboardEvent(element, clipboard), editingOf(project));
    element.textContent = "is not alone.";

    // The caret sits just after the bold "alone".
    select(element, 12);
    await pasteClipboard(clipboardEvent(element, clipboard), editingOf(project));
    await project.flushPendingEdits();
    expect(paragraphs(project)).toEqual([
      {
        type: "action",
        text: "is not aloneShe .",
        styles: [{ start: 7, end: 12, styles: ["bold"] }],
      },
    ]);
  });

  it("keeps the styles before the caret for plain text from other apps", async () => {
    const project = await openProject([styledLine]);
    const element = renderParagraph(styledLine);
    select(element, 13);
    await pasteClipboard(clipboardEvent(element, { "text/plain": "XY" }), editingOf(project));
    await project.flushPendingEdits();
    expect(paragraphs(project)[0].styles).toEqual([{ start: 11, end: 18, styles: ["bold"] }]);
  });

  it("pastes several styled elements as new elements with their styles, in one undo step", async () => {
    const second: ScreenplayParagraph = {
      id: "second",
      type: "dialogue",
      text: "Hello there.",
      styles: [{ start: 0, end: 5, styles: ["italic", "underline"] }],
    };
    const project = await openProject([styledLine, second]);
    const first = renderParagraph(styledLine);
    const next = renderParagraph(second);
    window.getSelection()!.setBaseAndExtent(first.firstChild!, 11, next.firstChild!, 5);
    const clipboard: Record<string, string> = {};
    expect(
      copyScreenplaySelection(clipboardEvent(first, clipboard), project.snapshot().paragraphs),
    ).toBe(true);

    document.body.replaceChildren();
    const target = await openProject([{ id: "end", type: "action", text: "End." }]);
    const element = renderParagraph({ id: "end", type: "action", text: "End." });
    select(element, 4);
    await target.asOneUndoStep(() =>
      pasteClipboard(clipboardEvent(element, clipboard), editingOf(target)),
    );
    await target.flushPendingEdits();
    expect(paragraphs(target)).toEqual([
      { type: "action", text: "End.", styles: undefined },
      { type: "action", text: "alone.", styles: [{ start: 0, end: 5, styles: ["bold"] }] },
      {
        type: "dialogue",
        text: "Hello",
        styles: [{ start: 0, end: 5, styles: ["italic", "underline"] }],
      },
    ]);
    expect(target.undo()).toBe(true);
    expect(paragraphs(target)).toEqual([{ type: "action", text: "End.", styles: undefined }]);
  });

  // A Character and a Dialogue copied from Write, ready to paste.
  const copiedElements = async () => {
    const source: ScreenplayParagraph[] = [
      { id: "who", type: "character", text: "MARA" },
      { id: "says", type: "dialogue", text: "Wait." },
    ];
    const project = await openProject(source);
    const who = renderParagraph(source[0]);
    const says = renderParagraph(source[1]);
    window.getSelection()!.setBaseAndExtent(who.firstChild!, 0, says.firstChild!, 5);
    const clipboard: Record<string, string> = {};
    copyScreenplaySelection(clipboardEvent(who, clipboard), project.snapshot().paragraphs);
    document.body.replaceChildren();
    return clipboard;
  };

  it("keeps the styles of the text a multi-element paste moves to its last element", async () => {
    const clipboard = await copiedElements();
    const project = await openProject([styledLine]);
    const element = renderParagraph(styledLine);
    select(element, 7);
    await project.asOneUndoStep(() =>
      pasteClipboard(clipboardEvent(element, clipboard), editingOf(project)),
    );
    await project.flushPendingEdits();
    expect(paragraphs(project)).toEqual([
      { type: "action", text: "She is MARA", styles: undefined },
      {
        type: "dialogue",
        text: "Wait.not alone.",
        styles: [{ start: 9, end: 14, styles: ["bold"] }],
      },
    ]);
    expect(project.undo()).toBe(true);
    expect(paragraphs(project)).toEqual([
      { type: "action", text: "She is not alone.", styles: styledLine.styles },
    ]);
  });

  it("keeps the styles of the end paragraph's text when a paste replaces a selection across paragraphs", async () => {
    const clipboard = await copiedElements();
    const opening: ScreenplayParagraph = {
      id: "opening",
      type: "action",
      text: "Rain falls hard.",
      styles: [{ start: 0, end: 4, styles: ["italic"] }],
    };
    const project = await openProject([opening, styledLine]);
    const first = renderParagraph(opening);
    const second = renderParagraph(styledLine);
    window.getSelection()!.setBaseAndExtent(first.firstChild!, 5, second.firstChild!, 7);
    await project.asOneUndoStep(() =>
      pasteClipboard(clipboardEvent(first, clipboard), editingOf(project)),
    );
    await project.flushPendingEdits();
    expect(paragraphs(project)).toEqual([
      {
        type: "action",
        text: "Rain MARA",
        styles: [{ start: 0, end: 4, styles: ["italic"] }],
      },
      {
        type: "dialogue",
        text: "Wait.not alone.",
        styles: [{ start: 9, end: 14, styles: ["bold"] }],
      },
    ]);
    expect(project.undo()).toBe(true);
    expect(paragraphs(project)).toEqual([
      { type: "action", text: opening.text, styles: opening.styles },
      { type: "action", text: styledLine.text, styles: styledLine.styles },
    ]);
  });
});
