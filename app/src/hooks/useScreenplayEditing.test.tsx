import { act, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ScreenplayParagraph } from "../lib/fdx";
import type { PendingCaret } from "./useEditorCaret";
import { useScreenplayEditing } from "./useScreenplayEditing";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const paragraphs: ScreenplayParagraph[] = [
  { id: "first", type: "scene-heading", text: "INT. KITCHEN" },
  { id: "second", type: "action", text: "Ann cooks." },
];

// The screenplay before its project has loaded: the editor is on screen, but there is no
// project to apply edits to yet.
function Editor({ focusParagraph }: { focusParagraph: (id: string | null) => void }) {
  const pendingCaret = useRef<PendingCaret | null>(null);
  const editing = useScreenplayEditing({
    project: null,
    mode: "write",
    paragraphs,
    pendingCaret,
    focusParagraph,
  });
  return (
    <div
      className="screenplay-editable"
      contentEditable
      suppressContentEditableWarning
      onKeyDown={editing.handleScreenplayKey}
      onInput={editing.handleScreenplayInput}
      onPaste={editing.pastePlainOrScreenplayText}
      onCut={editing.cutFormattedSelection}
    >
      {paragraphs.map((paragraph) => (
        <div key={paragraph.id} className="paragraph-editor" data-paragraph-id={paragraph.id}>
          {paragraph.text}
        </div>
      ))}
      <button type="button" onClick={() => void editing.insertElement("first", "action")}>
        Add
      </button>
    </div>
  );
}

let root: Root | null = null;
let host: HTMLElement;

const render = () => {
  const focusParagraph = vi.fn();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<Editor focusParagraph={focusParagraph} />));
  return focusParagraph;
};

const editors = () => [...host.querySelectorAll<HTMLElement>(".paragraph-editor")];

const select = (start: HTMLElement, startOffset: number, end = start, endOffset = startOffset) => {
  const range = document.createRange();
  range.setStart(start.firstChild!, startOffset);
  range.setEnd(end.firstChild!, endOffset);
  window.getSelection()!.removeAllRanges();
  window.getSelection()!.addRange(range);
};

const dispatch = (target: Element, event: Event) => {
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
};

const keydown = (key: string) =>
  new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });

const clipboardEvent = (type: "paste" | "cut") => {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", {
    value: { getData: () => "PASTED", setData: vi.fn() },
  });
  return event;
};

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.replaceChildren();
  window.getSelection()!.removeAllRanges();
});

describe("useScreenplayEditing without a project", () => {
  it("leaves keys to the browser, even over a selection that spans elements", () => {
    render();
    const [first, second] = editors();
    select(first, 4);
    expect(dispatch(first, keydown("Enter")).defaultPrevented).toBe(false);
    select(first, 4, second, 3);
    expect(dispatch(first, keydown("X")).defaultPrevented).toBe(false);
    expect(editors().map((element) => element.textContent)).toEqual(["INT. KITCHEN", "Ann cooks."]);
  });

  it("ignores pastes, cuts, and input", () => {
    render();
    const [first, second] = editors();
    select(first, 4, second, 3);
    expect(dispatch(first, clipboardEvent("paste")).defaultPrevented).toBe(false);
    expect(dispatch(first, clipboardEvent("cut")).defaultPrevented).toBe(false);
    first.textContent = "INT. HALL";
    expect(() => dispatch(first, new Event("input", { bubbles: true }))).not.toThrow();
  });

  it("does not insert an element", async () => {
    const focusParagraph = render();
    await act(async () => host.querySelector("button")!.click());
    expect(focusParagraph).not.toHaveBeenCalled();
  });
});
