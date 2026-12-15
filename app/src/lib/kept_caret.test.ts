import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { editorCursor } from "./caret_geometry";
import { currentKeptCaret, keepCaretAcrossTextChange, offsetAfterTextChange } from "./kept_caret";

describe("offsetAfterTextChange", () => {
  it("keeps offsets before the change", () => {
    expect(offsetAfterTextChange("INT. HOUSE", "INT. BARN HOUSE", 3)).toBe(3);
  });

  it("shifts offsets after the change by the change in length", () => {
    expect(offsetAfterTextChange("INT. HOUSE - DAY BO", "INT. HOUSE - DAY", 19)).toBe(16);
    expect(offsetAfterTextChange("Ann waits.", "Then Ann waits.", 10)).toBe(15);
  });

  it("moves offsets inside the changed span to the end of the new text", () => {
    expect(offsetAfterTextChange("INT. HOUSE - DAY", "INT. YARD - DAY", 7)).toBe(9);
  });

  it("keeps the offset when nothing changed", () => {
    expect(offsetAfterTextChange("same", "same", 2)).toBe(2);
  });
});

describe("keepCaretAcrossTextChange", () => {
  let host: HTMLElement;

  // One paragraph editor inside a focused editing host, like Write mode's.
  const render = (text: string) => {
    host = document.createElement("div");
    host.className = "screenplay-editable";
    host.contentEditable = "true";
    host.tabIndex = 0;
    const editor = document.createElement("div");
    editor.className = "paragraph-editor";
    editor.dataset.paragraphId = "h1";
    editor.textContent = text;
    host.append(editor);
    document.body.append(host);
    host.focus();
    return editor;
  };

  beforeEach(() => {
    // jsdom has no CSS.escape; the paragraph ids here need no escaping.
    vi.stubGlobal("CSS", { escape: (value: string) => value });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    host.remove();
    window.getSelection()?.removeAllRanges();
  });

  it("puts the caret back where it was after a collaborator rewrites the paragraph", () => {
    const editor = render("INT. HOUSE - DAY BO");
    window.getSelection()!.collapse(editor.firstChild, 19);
    const kept = currentKeptCaret();
    expect(kept).toEqual({ paragraphId: "h1", anchor: 19, head: 19, text: "INT. HOUSE - DAY BO" });

    // React rewrites the text node, which leaves the caret at its start.
    editor.firstChild!.nodeValue = "INT. HOUSE - DAY";
    window.getSelection()!.collapse(editor.firstChild, 0);
    expect(keepCaretAcrossTextChange(kept, "INT. HOUSE - DAY")).toBe(true);
    expect(editorCursor()).toEqual({ paragraphId: "h1", anchor: 16, head: 16 });
  });

  it("leaves the caret alone when its paragraph's text did not change", () => {
    const editor = render("Ann waits.");
    window.getSelection()!.collapse(editor.firstChild, 4);
    const kept = currentKeptCaret();
    window.getSelection()!.collapse(editor.firstChild, 2);
    expect(keepCaretAcrossTextChange(kept, "Ann waits.")).toBe(false);
    expect(keepCaretAcrossTextChange(kept, undefined)).toBe(false);
    expect(keepCaretAcrossTextChange(null, "Other")).toBe(false);
    expect(editorCursor()?.head).toBe(2);
  });

  it("leaves the caret alone once it has moved out of the editor", () => {
    const editor = render("Ann waits.");
    window.getSelection()!.collapse(editor.firstChild, 4);
    const kept = currentKeptCaret();
    host.blur();
    expect(currentKeptCaret()).toBeNull();
    expect(keepCaretAcrossTextChange(kept, "Ann waits!")).toBe(false);
  });
});
