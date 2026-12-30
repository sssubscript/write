import { describe, expect, it } from "vitest";
import {
  formatScreenplayClipboardHtml,
  formatScreenplayClipboardText,
  pastedParagraphs,
} from "./screenplay_clipboard";

describe("formatScreenplayClipboardText", () => {
  it("preserves screenplay spacing when copying multiple elements", () => {
    expect(
      formatScreenplayClipboardText([
        { type: "action", text: "She enters." },
        { type: "character", text: "MARA" },
        { type: "dialogue", text: "Hello." },
      ]),
    ).toBe("She enters.\n\n                    MARA\n\n          Hello.");
  });

  it("upper-cases Scene heading, Character, and Transition and right-aligns Transitions", () => {
    expect(
      formatScreenplayClipboardText([
        { type: "scene-heading", text: "int. house - day" },
        { type: "character", text: "mara" },
        { type: "parenthetical", text: "(quietly)" },
        { type: "dialogue", text: "Hello there." },
        { type: "transition", text: "cut to:" },
      ]),
    ).toBe(
      [
        "INT. HOUSE - DAY",
        "                    MARA",
        "               (quietly)",
        "          Hello there.",
        `${" ".repeat(53)}CUT TO:`,
      ].join("\n\n"),
    );
  });

  it("indents every line of multi-line Character, Parenthetical, and Dialogue elements", () => {
    expect(
      formatScreenplayClipboardText([
        { type: "scene-heading", text: "int. house" },
        { type: "character", text: "mara\n(v.o.)" },
        { type: "parenthetical", text: "(quietly,\nslowly)" },
        { type: "dialogue", text: "Line one\nline two" },
        { type: "action", text: "She waits.\nNothing." },
      ]),
    ).toBe(
      [
        "INT. HOUSE",
        "                    MARA\n                    (V.O.)",
        "               (quietly,\n               slowly)",
        "          Line one\n          line two",
        "She waits.\nNothing.",
      ].join("\n\n"),
    );
  });
});

describe("formatScreenplayClipboardText act breaks and lyrics", () => {
  it("centers and upper-cases act breaks and indents lyrics like dialogue", () => {
    expect(
      formatScreenplayClipboardText([
        { type: "new-act", text: "act one" },
        { type: "lyrics", text: "Happy birthday\nto you" },
        { type: "end-of-act", text: "end of act one" },
      ]),
    ).toBe(
      [
        `${" ".repeat(26)}ACT ONE`,
        "          Happy birthday\n          to you",
        `${" ".repeat(23)}END OF ACT ONE`,
      ].join("\n\n"),
    );
  });
});

describe("formatScreenplayClipboardHtml", () => {
  it("upper-cases the text itself so targets that drop text-transform still show it", () => {
    const html = formatScreenplayClipboardHtml([
      { type: "scene-heading", text: "int. house - day" },
      { type: "character", text: "mara" },
      { type: "dialogue", text: "Hello there." },
      { type: "transition", text: "cut to:" },
    ]);
    const texts = [...new DOMParser().parseFromString(html, "text/html").body.children].map(
      (element) => element.textContent,
    );
    expect(texts).toEqual(["INT. HOUSE - DAY", "MARA", "Hello there.", "CUT TO:"]);
  });
});

describe("pastedParagraphs", () => {
  const copied = [
    { type: "scene-heading" as const, text: "INT. HOUSE - DAY" },
    { type: "action" as const, text: "Mara walks in." },
    { type: "character" as const, text: "MARA" },
  ];

  it("reads Write's own copied paragraphs back with their types", () => {
    const html = `<meta charset="utf-8"><!--StartFragment-->${formatScreenplayClipboardHtml(copied)}<!--EndFragment-->`;
    expect(pastedParagraphs({ html, text: formatScreenplayClipboardText(copied) })).toEqual(copied);
  });

  it("keeps the typed letter case when pasting Write's copy back", () => {
    const typed = [
      { type: "scene-heading" as const, text: "int. house - day" },
      { type: "character" as const, text: 'mara "M"' },
      { type: "transition" as const, text: "cut to:" },
    ];
    const html = formatScreenplayClipboardHtml(typed);
    expect(pastedParagraphs({ html, text: formatScreenplayClipboardText(typed) })).toEqual(typed);
  });

  it("keeps escaped markup in copied text as text", () => {
    const html = formatScreenplayClipboardHtml([{ type: "action", text: "<b>A & B</b>" }]);
    expect(pastedParagraphs({ html, text: "" })).toEqual([
      { type: "action", text: "<b>A & B</b>" },
    ]);
  });

  it("falls back to plain text for HTML from other apps", () => {
    expect(
      pastedParagraphs({ html: "<div><b>BOLD</b></div><div>NEXT</div>", text: "BOLD\r\nNEXT" }),
    ).toEqual([{ text: "BOLD\nNEXT" }]);
  });

  it("ignores unknown screenplay types", () => {
    expect(
      pastedParagraphs({ html: '<div data-screenplay-type="bogus">X</div>', text: "X" }),
    ).toEqual([{ text: "X" }]);
  });

  it("turns vertical tabs and form feeds into line breaks and drops other control characters", () => {
    expect(pastedParagraphs({ html: "", text: "A\u000BB\u0001C\u000CD\tE" })).toEqual([
      { text: "A\nBC\nD\tE" },
    ]);
  });

  it("cleans control characters out of Write's own copied paragraphs", () => {
    const html = formatScreenplayClipboardHtml([{ type: "action", text: "A\u0001B" }]);
    expect(pastedParagraphs({ html, text: "" })).toEqual([{ type: "action", text: "AB" }]);
  });

  it("reads the styled ranges of Write's own copied paragraphs back", () => {
    const styled = [
      {
        type: "action" as const,
        text: "She is not alone.",
        styles: [
          { start: 7, end: 10, styles: ["italic" as const] },
          { start: 11, end: 16, styles: ["bold" as const, "underline" as const] },
        ],
      },
      {
        type: "character" as const,
        text: "mara",
        styles: [{ start: 0, end: 4, styles: ["strikeout" as const, "allcaps" as const] }],
      },
      { type: "dialogue" as const, text: "Plain." },
    ];
    const html = formatScreenplayClipboardHtml(styled);
    expect(pastedParagraphs({ html, text: formatScreenplayClipboardText(styled) })).toEqual(styled);
  });

  it("shows copied styles to other apps as inline CSS", () => {
    const html = formatScreenplayClipboardHtml([
      {
        type: "action",
        text: "A <b> c",
        styles: [
          { start: 0, end: 1, styles: ["bold", "italic"] },
          { start: 2, end: 5, styles: ["underline", "strikeout"] },
        ],
      },
    ]);
    const element = new DOMParser().parseFromString(html, "text/html").body.firstElementChild!;
    expect(element.textContent).toBe("A <b> c");
    expect([...element.querySelectorAll("span")].map((span) => span.getAttribute("style"))).toEqual(
      ["font-weight:bold;font-style:italic", "text-decoration:underline line-through"],
    );
  });

  it("drops malformed styled ranges from a pasted clipboard", () => {
    const html = `<div data-screenplay-type="action" data-screenplay-text="Rain falls." data-screenplay-styles='[{"start":0,"end":4,"styles":["bold"]},{"start":5,"end":99,"styles":["italic"]},{"start":0,"end":2,"styles":["blink"]},"x"]'>Rain falls.</div>`;
    expect(pastedParagraphs({ html, text: "" })).toEqual([
      {
        type: "action",
        text: "Rain falls.",
        styles: [
          { start: 0, end: 4, styles: ["bold"] },
          { start: 5, end: 11, styles: ["italic"] },
        ],
      },
    ]);
    const broken = html.replace(/data-screenplay-styles='[^']*'/, "data-screenplay-styles='{'");
    expect(pastedParagraphs({ html: broken, text: "" })).toEqual([
      { type: "action", text: "Rain falls." },
    ]);
  });

  it("pastes nothing for an empty clipboard", () => {
    expect(pastedParagraphs({ html: "", text: "" })).toEqual([]);
  });
});
