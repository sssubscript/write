import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CollaboratorPresence } from "../lib/project";
import { RemoteCaret, RemotePointers } from "./RemotePresence";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const author = { id: "author-1", name: "Ada", color: "rgb(255, 0, 0)" };

const presence = (overrides: Partial<CollaboratorPresence> = {}): CollaboratorPresence => ({
  clientId: 7,
  author,
  ...overrides,
});

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  // jsdom has no CSS.escape; this covers the characters an attribute selector needs escaped.
  vi.stubGlobal("CSS", { escape: (value: string) => value.replace(/["\\]/g, "\\$&") });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

const render = (node: React.ReactNode) => act(() => root.render(node));

// jsdom does no layout, so give the textarea and the mirror's marker span fixed offsets.
const stubLayout = (textarea: HTMLTextAreaElement) => {
  Object.defineProperties(textarea, {
    offsetLeft: { value: 100 },
    offsetTop: { value: 200 },
    scrollLeft: { value: 5, writable: true },
    scrollTop: { value: 30, writable: true },
  });
  const mirrors: HTMLElement[] = [];
  const append = document.body.append.bind(document.body);
  vi.spyOn(document.body, "append").mockImplementation((...nodes) => {
    for (const node of nodes)
      if (node instanceof HTMLElement && node !== container) mirrors.push(node);
    append(...nodes);
  });
  vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.tagName === "SPAN" ? 40 : 0;
  });
  vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.tagName === "SPAN" ? 60 : 0;
  });
  return mirrors;
};

const addTextarea = (paragraphId: string) => {
  const textarea = document.createElement("textarea");
  textarea.dataset.paragraphId = paragraphId;
  document.body.append(textarea);
  return textarea;
};

const caret = () => container.querySelector<HTMLElement>(".remote-caret");

describe("RemoteCaret", () => {
  it("places the caret at the measured offset inside the matching paragraph", () => {
    const textarea = addTextarea("p-1");
    const mirrors = stubLayout(textarea);

    render(
      <RemoteCaret
        presence={presence({ cursor: { paragraphId: "p-1", anchor: 3, head: 5 } })}
        text="Hello world"
      />,
    );

    // textarea offset + marker offset - textarea scroll
    expect(caret()?.style.left).toBe("135px");
    expect(caret()?.style.top).toBe("230px");
    expect(caret()?.getAttribute("aria-label")).toBe("Ada's cursor");
    expect(caret()?.textContent).toBe("Ada");

    expect(mirrors).toHaveLength(1);
    const [mirror] = mirrors;
    expect(mirror.textContent).toBe("Hello​");
    expect(mirror.style.visibility).toBe("hidden");
    expect(mirror.isConnected).toBe(false);
    expect(document.body.contains(mirror)).toBe(false);
  });

  it("re-measures when the text changes", () => {
    const textarea = addTextarea("p-1");
    const mirrors = stubLayout(textarea);
    const p = presence({ cursor: { paragraphId: "p-1", anchor: 0, head: 2 } });

    render(<RemoteCaret presence={p} text="Hello" />);
    render(<RemoteCaret presence={p} text="Jello" />);

    expect(mirrors.map((mirror) => mirror.textContent)).toEqual(["He​", "Je​"]);
    expect(mirrors.every((mirror) => !mirror.isConnected)).toBe(true);
  });

  it("stays at the origin without a cursor", () => {
    const textarea = addTextarea("p-1");
    const mirrors = stubLayout(textarea);

    render(<RemoteCaret presence={presence()} text="Hello" />);

    expect(caret()?.style.left).toBe("0px");
    expect(caret()?.style.top).toBe("0px");
    expect(mirrors).toHaveLength(0);
  });

  it("stays at the origin when the cursor's paragraph is not in the document", () => {
    const textarea = addTextarea("p-1");
    const mirrors = stubLayout(textarea);

    render(
      <RemoteCaret
        presence={presence({ cursor: { paragraphId: "missing", anchor: 0, head: 1 } })}
        text="Hello"
      />,
    );

    expect(caret()?.style.left).toBe("0px");
    expect(caret()?.style.top).toBe("0px");
    expect(mirrors).toHaveLength(0);
  });
});

describe("RemoteCaret in a contentEditable paragraph", () => {
  // jsdom does no layout: the caret's positioned ancestor is the rendering container, which
  // sits at (100, 200) at 500px wide, and the browser puts the measured caret at (150, 240).
  const stubEditorLayout = (renderedWidth = 500) => {
    vi.spyOn(HTMLElement.prototype, "offsetParent", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains("remote-caret") ? container : null;
    });
    vi.spyOn(container, "getBoundingClientRect").mockReturnValue(
      new DOMRect(100, 200, renderedWidth, 300),
    );
    vi.spyOn(container, "offsetWidth", "get").mockReturnValue(500);
    const measured: number[] = [];
    Object.defineProperty(Range.prototype, "getClientRects", {
      configurable: true,
      value(this: Range) {
        measured.push(this.startOffset);
        return [{ left: 150, top: 240, height: 20 }];
      },
    });
    return measured;
  };

  const addEditor = (paragraphId: string, text: string) => {
    const editor = document.createElement("div");
    editor.className = "paragraph-editor";
    editor.dataset.paragraphId = paragraphId;
    editor.textContent = text;
    document.body.append(editor);
    return editor;
  };

  afterEach(() => {
    delete (Range.prototype as Partial<Range>).getClientRects;
  });

  it("places the caret at the measured offset relative to its positioned ancestor", () => {
    addEditor("p-1", "Hello world");
    addTextarea("p-1");
    const measured = stubEditorLayout();

    render(
      <RemoteCaret
        presence={presence({ cursor: { paragraphId: "p-1", anchor: 3, head: 5 } })}
        text="Hello world"
      />,
    );

    expect(measured).toEqual([5]);
    expect(caret()?.style.left).toBe("50px");
    expect(caret()?.style.top).toBe("40px");
  });

  it("undoes the ancestor's CSS zoom and clamps a head past the end of the text", () => {
    addEditor("p-1", "Hi");
    const measured = stubEditorLayout(400);

    render(
      <RemoteCaret
        presence={presence({ cursor: { paragraphId: "p-1", anchor: 9, head: 9 } })}
        text="Hi"
      />,
    );

    expect(measured).toEqual([2]);
    // (150 - 100) / 0.8 and (240 - 200) / 0.8
    expect(caret()?.style.left).toBe("62.5px");
    expect(caret()?.style.top).toBe("50px");
  });
});

describe("RemotePointers", () => {
  it("renders a pointer only for presences that have one", () => {
    render(
      <RemotePointers
        presences={[
          presence({ pointer: { x: 0.25, y: 0.5 } }),
          presence({ clientId: 8, author: { id: "author-2", name: "Bo", color: "blue" } }),
        ]}
        pageIndex={0}
      />,
    );

    const pointers = container.querySelectorAll<HTMLElement>(".remote-pointer");
    expect(pointers).toHaveLength(1);
    const [pointer] = pointers;
    expect(pointer.getAttribute("aria-label")).toBe("Ada's pointer");
    expect(pointer.style.left).toBe("25%");
    expect(pointer.style.top).toBe("50%");
    expect(pointer.style.color).toBe("rgb(255, 0, 0)");
    expect(pointer.textContent).toBe("Ada");
  });

  it("renders nothing when no presence has a pointer", () => {
    render(<RemotePointers presences={[presence()]} pageIndex={0} />);

    expect(container.querySelector(".remote-pointer")).toBeNull();
  });

  it("renders only the pointers over its own page (#428)", () => {
    const presences = [
      presence({ pointer: { x: 0.1, y: 0.2, page: 1 } }),
      presence({
        clientId: 8,
        author: { id: "author-2", name: "Bo", color: "blue" },
        pointer: { x: 0.3, y: 0.4 },
      }),
    ];
    render(<RemotePointers presences={presences} pageIndex={1} />);
    expect(
      [...container.querySelectorAll(".remote-pointer")].map((p) => p.getAttribute("aria-label")),
    ).toEqual(["Ada's pointer"]);

    // A pointer without a page, from an older copy of Write, stays on the first page.
    render(<RemotePointers presences={presences} pageIndex={0} />);
    expect(
      [...container.querySelectorAll(".remote-pointer")].map((p) => p.getAttribute("aria-label")),
    ).toEqual(["Bo's pointer"]);

    render(<RemotePointers presences={presences} pageIndex={2} />);
    expect(container.querySelector(".remote-pointer")).toBeNull();
  });
});
