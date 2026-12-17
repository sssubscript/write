import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ScreenplayParagraph } from "./fdx";
import type { LocalProject } from "./project";
import { formatScreenplayClipboardHtml } from "./screenplay_clipboard";
import { pasteClipboard, type ScreenplayEditing } from "./screenplay_editing";

const rain: ScreenplayParagraph = { id: "p1", type: "action", text: "Rain falls." };

// Renders the paragraph being pasted into, with the caret at its end.
const renderParagraph = () => {
  const element = document.createElement("div");
  element.className = "paragraph-editor";
  element.dataset.paragraphId = rain.id;
  element.contentEditable = "true";
  element.textContent = rain.text;
  document.body.append(element);
  const range = document.createRange();
  range.setStart(element.firstChild!, rain.text.length);
  window.getSelection()!.removeAllRanges();
  window.getSelection()!.addRange(range);
  return element;
};

const pasteEvent = (target: HTMLElement, clipboard: { text?: string; html?: string }) =>
  ({
    target,
    preventDefault: vi.fn(),
    clipboardData: {
      getData: (type: string) => (type === "text/plain" ? clipboard.text : clipboard.html) || "",
    },
  }) as unknown as React.ClipboardEvent<HTMLDivElement>;

const editing = (project: Partial<LocalProject>): ScreenplayEditing => ({
  project: {
    asOneUndoStep: (edit) => edit(),
    asOneUpdate: (edit) => edit(),
    ...project,
  } as LocalProject,
  paragraphs: [rain],
  pendingCaret: { current: null },
  focusParagraph: vi.fn(),
});

beforeEach(() => {
  // jsdom has no CSS.escape; the paragraph ids here need no escaping.
  vi.stubGlobal("CSS", { escape: (value: string) => value });
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  window.getSelection()!.removeAllRanges();
});

describe("pasteClipboard", () => {
  it("focuses a pasted paragraph that has not rendered yet and leaves its caret pending", async () => {
    const element = renderParagraph();
    const target = editing({
      updateParagraph: vi.fn(),
      commitParagraph: vi.fn(async () => undefined),
      changeParagraphType: vi.fn(async () => undefined),
      insertParagraphs: vi.fn(() => ["p2"]),
    });
    await pasteClipboard(
      pasteEvent(element, {
        html: formatScreenplayClipboardHtml([
          { type: "action", text: " Hard." },
          { type: "action", text: "Thunder." },
        ]),
      }),
      target,
    );
    expect(target.pendingCaret.current?.paragraphId).toBe("p2");
    expect(target.focusParagraph).toHaveBeenCalledWith("p2", true);
  });

  it("leaves the caret pending without refocusing when its paragraph has left the page", async () => {
    const element = renderParagraph();
    const target = editing({
      updateParagraph: vi.fn(() => element.remove()),
      commitParagraph: vi.fn(async () => undefined),
    });
    await pasteClipboard(pasteEvent(element, { text: " Hard." }), target);
    expect(target.pendingCaret.current).toEqual({ paragraphId: "p1", offset: 17 });
    expect(target.focusParagraph).not.toHaveBeenCalled();
  });
});
