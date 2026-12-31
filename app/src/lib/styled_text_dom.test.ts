import { afterEach, describe, expect, it } from "vitest";
import { syncStyledText, textStyleCss } from "./styled_text_dom";

const editorWith = (html: string) => {
  const editor = document.createElement("div");
  editor.innerHTML = html;
  document.body.append(editor);
  return editor;
};

afterEach(() => {
  window.getSelection()?.removeAllRanges();
  document.body.replaceChildren();
});

describe("textStyleCss", () => {
  it("maps every style to its CSS", () => {
    expect(textStyleCss(["bold", "italic", "underline", "strikeout", "allcaps"])).toEqual({
      fontWeight: "bold",
      fontStyle: "italic",
      textDecorationLine: "underline line-through",
      textTransform: "uppercase",
    });
  });
});

describe("syncStyledText", () => {
  it("rebuilds an editor holding a child that is not a style span", () => {
    const editor = editorWith("ab<b>cd</b>");
    syncStyledText(editor, "abcd", [{ start: 2, end: 4, styles: ["bold"] }]);
    expect(editor.innerHTML).toBe(
      'ab<span data-text-style="bold" style="font-weight: bold;">cd</span>',
    );
  });

  it("leaves an editor that already matches", () => {
    const editor = editorWith("ab");
    syncStyledText(editor, "ab", [{ start: 0, end: 1, styles: ["bold"] }]);
    const span = editor.firstChild;
    syncStyledText(editor, "ab", [{ start: 0, end: 1, styles: ["bold"] }]);
    expect(editor.firstChild).toBe(span);
  });

  it("keeps a selection inside the editor at the same text offsets", () => {
    const editor = editorWith("abcdef");
    const text = editor.firstChild!;
    window.getSelection()!.setBaseAndExtent(text, 1, text, 5);

    syncStyledText(editor, "abcdef", [{ start: 2, end: 4, styles: ["italic"] }]);

    const [before, span, after] = Array.from(editor.childNodes);
    expect(span.textContent).toBe("cd");
    const selection = window.getSelection()!;
    expect(selection.anchorNode).toBe(before);
    expect(selection.anchorOffset).toBe(1);
    expect(selection.focusNode).toBe(after);
    expect(selection.focusOffset).toBe(1);
  });

  it("leaves a selection outside the editor alone", () => {
    const outside = editorWith("xyz");
    const editor = editorWith("abc");
    window.getSelection()!.setBaseAndExtent(outside.firstChild!, 1, outside.firstChild!, 2);

    syncStyledText(editor, "abc", [{ start: 0, end: 1, styles: ["bold"] }]);

    const selection = window.getSelection()!;
    expect(selection.anchorNode).toBe(outside.firstChild);
    expect(selection.focusOffset).toBe(2);
  });
});
