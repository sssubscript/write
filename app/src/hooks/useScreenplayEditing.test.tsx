import { act, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EditorMode } from "../lib/editor_mode";
import type { ScreenplayParagraph } from "../lib/fdx";
import type { LocalProject } from "../lib/project";
import type { PendingCaret } from "./useEditorCaret";
import { useScreenplayEditing } from "./useScreenplayEditing";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const paragraphs: ScreenplayParagraph[] = [
  { id: "first", type: "scene-heading", text: "INT. KITCHEN" },
  { id: "second", type: "action", text: "Ann cooks." },
];

let editing: ReturnType<typeof useScreenplayEditing>;

// The screenplay editor; by default before its project has loaded, when the editor is on
// screen but there is no project to apply edits to yet.
function Editor({
  focusParagraph,
  project = null,
  mode = "write",
}: {
  focusParagraph: (id: string | null) => void;
  project?: LocalProject | null;
  mode?: EditorMode;
}) {
  const pendingCaret = useRef<PendingCaret | null>(null);
  editing = useScreenplayEditing({ project, mode, paragraphs, pendingCaret, focusParagraph });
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

const render = (project: LocalProject | null = null, mode: EditorMode = "write") => {
  const focusParagraph = vi.fn();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(<Editor focusParagraph={focusParagraph} project={project} mode={mode} />),
  );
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

// A project that only records Write's undo history; these edits never reach its document.
const historyProject = () => {
  const project = { undo: vi.fn(), redo: vi.fn() };
  return { project, local: project as unknown as LocalProject };
};

const nativeInput = (type: "beforeinput" | "input", inputType: string) =>
  new InputEvent(type, { inputType, bubbles: true, cancelable: true });

describe("useScreenplayEditing with the browser's Undo and Redo", () => {
  it.each([
    ["historyUndo", "undo"],
    ["historyRedo", "redo"],
  ] as const)("runs Write's %s history instead in Write mode", (inputType, action) => {
    const { project, local } = historyProject();
    render(local);
    const event = nativeInput("beforeinput", inputType);
    editing.guardNativeEdit(event);
    expect(event.defaultPrevented).toBe(true);
    expect(project[action]).toHaveBeenCalledTimes(1);
  });

  it("leaves the browser's Undo alone outside Write mode", () => {
    const { project, local } = historyProject();
    render(local, "annotate");
    const event = nativeInput("beforeinput", "historyUndo");
    editing.guardNativeEdit(event);
    expect(event.defaultPrevented).toBe(false);
    expect(project.undo).not.toHaveBeenCalled();
  });

  it.each([
    ["historyUndo", "undo"],
    ["historyRedo", "redo"],
  ] as const)("reverts a script-run %s and runs Write's history", (inputType, action) => {
    const { project, local } = historyProject();
    render(local);
    const [first] = editors();
    // The browser's own history has already changed the page by the time `input` fires.
    first.textContent = "INT. HALL";
    dispatch(first, nativeInput("input", inputType));
    expect(project[action]).toHaveBeenCalledTimes(1);
    // The early return skips syncing the browser's text into the document.
    expect(editors().map((element) => element.textContent)).toEqual(["INT. KITCHEN", "Ann cooks."]);
  });
});
