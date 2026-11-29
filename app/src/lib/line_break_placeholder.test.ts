import { describe, expect, it } from "vitest";
import { syncLineBreakPlaceholder } from "./line_break_placeholder";

const editorWith = (text: string) => {
  const editor = document.createElement("div");
  editor.textContent = text;
  return editor;
};

const placeholders = (editor: HTMLElement) =>
  editor.querySelectorAll("br[data-line-break-placeholder]");

describe("syncLineBreakPlaceholder", () => {
  it("adds one placeholder after a trailing newline without changing the text", () => {
    const editor = editorWith("Mara walks in.\n");
    syncLineBreakPlaceholder(editor);
    syncLineBreakPlaceholder(editor);
    expect(placeholders(editor)).toHaveLength(1);
    expect(editor.lastChild).toBe(placeholders(editor)[0]);
    expect(editor.textContent).toBe("Mara walks in.\n");
  });

  it("adds nothing when the text does not end with a newline", () => {
    for (const text of ["", "Mara walks in.", "Mara\nwalks in."]) {
      const editor = editorWith(text);
      syncLineBreakPlaceholder(editor);
      expect(placeholders(editor)).toHaveLength(0);
    }
  });

  it("removes the placeholder once text follows the newline", () => {
    const editor = editorWith("Mara walks in.\n");
    syncLineBreakPlaceholder(editor);
    editor.firstChild!.textContent = "Mara walks in.\nShe sits.";
    syncLineBreakPlaceholder(editor);
    expect(placeholders(editor)).toHaveLength(0);
  });

  it("moves a placeholder the browser left before typed text back to the end", () => {
    const editor = editorWith("Mara walks in.\n");
    syncLineBreakPlaceholder(editor);
    editor.append("\n");
    syncLineBreakPlaceholder(editor);
    expect(placeholders(editor)).toHaveLength(1);
    expect(editor.lastChild).toBe(placeholders(editor)[0]);
  });
});
