import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount, type WriteConfig } from "./embed";
import { formatScreenplayClipboardHtml } from "./lib/screenplay_clipboard";
import { signalingTopicFor } from "./lib/share_room";

vi.setConfig({ testTimeout: 30000 });

// Real WebRTC can't run under jsdom, so collaboration goes through an in-memory provider whose
// awareness the tests can fill with remote collaborators.
type AwarenessState = Record<string, unknown>;
class FakeAwareness {
  clientID = 1;
  states = new Map<number, AwarenessState>([[1, {}]]);
  listeners = new Set<() => void>();
  getStates() {
    return this.states;
  }
  getLocalState() {
    return this.states.get(this.clientID) ?? null;
  }
  setLocalStateField(field: string, value: unknown) {
    this.states.set(this.clientID, { ...this.getLocalState(), [field]: value });
    this.emit();
  }
  setRemoteState(clientId: number, state: AwarenessState) {
    this.states.set(clientId, state);
    this.emit();
  }
  on(_event: string, listener: () => void) {
    this.listeners.add(listener);
  }
  emit() {
    for (const listener of this.listeners) listener();
  }
}
const providers = vi.hoisted(
  () =>
    [] as Array<{
      room: string;
      password?: string;
      awareness: FakeAwareness;
      doc: { getArray: (name: string) => { length: number } };
      destroyed: boolean;
      signalingConns: Array<{ connected: boolean; unsuccessfulReconnects: number }>;
    }>,
);
vi.mock("y-webrtc", () => ({
  WebrtcProvider: class {
    awareness: FakeAwareness;
    room: string;
    password?: string;
    doc: { clientID: number; getArray: (name: string) => { length: number } };
    connected = true;
    destroyed = false;
    signalingConns = [{ connected: true, unsuccessfulReconnects: 0 }];
    constructor(
      room: string,
      doc: { clientID: number; getArray: (name: string) => { length: number } },
      options?: { password?: string },
    ) {
      this.room = room;
      this.doc = doc;
      this.password = options?.password;
      this.awareness = new FakeAwareness();
      this.awareness.clientID = doc.clientID;
      this.awareness.states = new Map([[doc.clientID, {}]]);
      providers.push(this);
    }
    on() {}
    destroy() {
      this.destroyed = true;
    }
  },
}));

// jsdom does not implement CSS.escape, scrolling, or object URLs, which the editor uses.
globalThis.CSS ??= { escape: (value: string) => value.replace(/[^\w-]/g, "\\$&") } as typeof CSS;
Element.prototype.scrollTo ??= () => undefined;
Element.prototype.scrollIntoView ??= () => undefined;

const waitFor = async <T,>(
  read: () => T | null | undefined | false,
  timeout = 5000,
): Promise<T> => {
  const started = Date.now();
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() - started > timeout) throw new Error("Timed out waiting for condition");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let host: HTMLElement;
let handle: { unmount: () => void } | null = null;

// A script joining a share room has no paragraphs until a peer sends the room's document.
const setup = async (config?: Partial<WriteConfig>, { joining = false } = {}) => {
  host = document.createElement("div");
  document.body.append(host);
  handle = mount(host, config);
  if (!joining) await waitFor(() => paragraphs()[0]);
  // Wait for the identity, which loads alongside the project.
  await waitFor(() => host.querySelector(".identity-name-input, .identity-name a"));
};

const paragraphs = () => [
  ...host.querySelectorAll<HTMLElement>(".paragraph-editor[data-paragraph-id]"),
];
const texts = () => paragraphs().map((element) => element.textContent);
const types = () =>
  [...host.querySelectorAll<HTMLElement>(".paragraph[data-paragraph-id]")].map((element) =>
    [...element.classList].find((name) => name.startsWith("paragraph-"))!.slice(10),
  );
const editable = () => host.querySelector<HTMLElement>(".screenplay-editable")!;
const button = (label: string | RegExp, root: ParentNode = document) => {
  const match = [...root.querySelectorAll<HTMLButtonElement>("button")].find((element) =>
    typeof label === "string"
      ? element.textContent?.trim() === label || element.getAttribute("aria-label") === label
      : label.test(element.textContent || ""),
  );
  if (!match) throw new Error(`No button ${label}`);
  return match;
};
const findButton = (label: string | RegExp) =>
  waitFor(() => {
    try {
      return button(label);
    } catch {
      return null;
    }
  });
const dialog = () => waitFor(() => document.querySelector<HTMLElement>("[role=dialog]"));
const noDialog = () => waitFor(() => !document.querySelector("[role=dialog]"));

const placeCaret = (element: HTMLElement, start: number, end = start) => {
  const node = element.firstChild ?? element;
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(node, end);
  window.getSelection()!.removeAllRanges();
  window.getSelection()!.addRange(range);
};

const selectAcross = (
  start: HTMLElement,
  startOffset: number,
  end: HTMLElement,
  endOffset: number,
) => {
  const range = document.createRange();
  range.setStart(start.firstChild!, startOffset);
  range.setEnd(end.firstChild!, endOffset);
  window.getSelection()!.removeAllRanges();
  window.getSelection()!.addRange(range);
};

const type = async (index: number, text: string) => {
  const paragraph = paragraphs()[index];
  paragraph.textContent = text;
  placeCaret(paragraph, text.length);
  editable().dispatchEvent(new Event("input", { bubbles: true }));
  await waitFor(() => texts()[index] === text);
};

// React flushes updates from natively dispatched events in a microtask, so let it render.
const settle = () => sleep(10);

const press = async (target: Element, key: string, options: KeyboardEventInit = {}) => {
  target.dispatchEvent(
    new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...options }),
  );
  await settle();
};

const click = async (target: HTMLElement) => {
  target.click();
  await settle();
};

const change = async (
  element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string,
) => {
  const prototype = Object.getPrototypeOf(element);
  Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(element, value);
  element.dispatchEvent(
    new Event(element instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }),
  );
  await settle();
};

const openMenu = async (trigger: HTMLElement) => {
  await press(trigger, "Enter");
  return waitFor(() => document.querySelector<HTMLElement>("[role=menu]"));
};
const menuItem = (label: string) =>
  [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find(
    (element) => element.textContent?.trim() === label,
  )!;

const selectInTextarea = (index: number, start: number, end: number) => {
  const textarea = host.querySelectorAll<HTMLTextAreaElement>("textarea[data-paragraph-id]")[index];
  textarea.setSelectionRange(start, end);
  textarea.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
};

/** Writes a two-scene screenplay through the keyboard. */
const writeTwoScenes = async () => {
  await type(0, "INT. KITCHEN - NIGHT");
  await press(paragraphs()[0], "Enter");
  await waitFor(() => paragraphs().length === 2);
  await type(1, "Ann cooks.");
  await press(paragraphs()[1], "Enter");
  await waitFor(() => paragraphs().length === 3);
  await type(2, "EXT. GARDEN - DAY");
  await change(
    host.querySelectorAll<HTMLSelectElement>(".element-type-select")[2],
    "scene-heading",
  );
  await waitFor(() => types()[2] === "scene-heading");
};

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  localStorage.clear();
  history.replaceState(null, "", "/");
  providers.length = 0;
});

afterEach(async () => {
  handle?.unmount();
  handle = null;
  await sleep(50);
  document.body.replaceChildren();
  document.getElementById("subscript-write-styles")?.remove();
  vi.restoreAllMocks();
});

describe("writing with the keyboard", () => {
  it("adds the next element on Enter and cycles element types with Tab and Shift+Tab", async () => {
    await setup();
    await type(0, "INT. KITCHEN - NIGHT");
    await press(paragraphs()[0], "Enter");
    await waitFor(() => paragraphs().length === 2);
    expect(types()).toEqual(["scene-heading", "action"]);

    await press(paragraphs()[1], "Tab");
    await waitFor(() => types()[1] === "character");
    expect(host.querySelector(".scene-list")?.textContent).toContain("INT. KITCHEN - NIGHT");

    await press(paragraphs()[1], "Tab", { shiftKey: true });
    await waitFor(() => types()[1] === "action");
    await press(paragraphs()[1], "Tab", { shiftKey: true });
    await waitFor(() => types()[1] === "scene-heading");
  });

  it("splits a line inside an element and deletes selections and characters", async () => {
    await setup();
    await type(0, "ANN COOKS");
    const first = paragraphs()[0];
    placeCaret(first, 3);
    await press(first, "Enter");
    await waitFor(() => texts()[0] === "ANN\n COOKS");

    placeCaret(paragraphs()[0], 0, 4);
    await press(paragraphs()[0], "Backspace");
    await waitFor(() => texts()[0] === " COOKS");

    placeCaret(paragraphs()[0], 0);
    await press(paragraphs()[0], "Delete");
    await waitFor(() => texts()[0] === "COOKS");
    expect(paragraphs()).toHaveLength(1);
  });

  it("pushes an element down on Enter at its start and keeps the caret there", async () => {
    await setup();
    await type(0, "INT. HOUSE - DAY");
    await press(paragraphs()[0], "Enter");
    await waitFor(() => paragraphs().length === 2);
    await type(1, "Mara walks in.");
    const caretAtStartOf = (text: string) => {
      const selection = window.getSelection()!;
      const element =
        selection.anchorNode?.parentElement?.closest<HTMLElement>("[data-paragraph-id]");
      return selection.isCollapsed && selection.anchorOffset === 0 && element?.textContent === text;
    };

    // At a later element, the new one goes above it, typed as it would follow the previous one.
    placeCaret(paragraphs()[1], 0);
    await press(paragraphs()[1], "Enter");
    await waitFor(() => paragraphs().length === 3);
    expect(texts()).toEqual(["INT. HOUSE - DAY", "", "Mara walks in."]);
    expect(types()).toEqual(["scene-heading", "action", "action"]);
    await waitFor(() => caretAtStartOf("Mara walks in."));

    // At the first element, the new one takes the element's own type.
    placeCaret(paragraphs()[0], 0);
    await press(paragraphs()[0], "Enter");
    await waitFor(() => paragraphs().length === 4);
    expect(texts()).toEqual(["", "INT. HOUSE - DAY", "", "Mara walks in."]);
    expect(types()).toEqual(["scene-heading", "scene-heading", "action", "action"]);
    await waitFor(() => caretAtStartOf("INT. HOUSE - DAY"));
  });

  it("merges, removes, and steps over empty elements with Delete and Backspace", async () => {
    await setup();
    await type(0, "FADE IN:");
    await press(paragraphs()[0], "Enter");
    await waitFor(() => paragraphs().length === 2);
    await type(1, "Rain.");

    // Delete at the end of an element pulls the next element up into it.
    placeCaret(paragraphs()[0], "FADE IN:".length);
    await press(paragraphs()[0], "Delete");
    await waitFor(() => paragraphs().length === 1 && texts()[0] === "FADE IN:Rain.");

    // Delete at the end of the last element has nothing to merge.
    placeCaret(paragraphs()[0], "FADE IN:Rain.".length);
    await press(paragraphs()[0], "Delete");
    await sleep(50);
    expect(texts()).toEqual(["FADE IN:Rain."]);

    // An empty element is removed by Delete (focusing the next) or Backspace (the previous).
    await press(paragraphs()[0], "Enter");
    await waitFor(() => paragraphs().length === 2);
    await press(paragraphs()[1], "Enter");
    await waitFor(() => paragraphs().length === 3);
    await type(2, "Thunder.");
    await press(paragraphs()[1], "Delete");
    await waitFor(() => paragraphs().length === 2);
    expect(texts()).toEqual(["FADE IN:Rain.", "Thunder."]);

    await type(1, "");
    await press(paragraphs()[1], "Backspace");
    await waitFor(() => paragraphs().length === 1);

    // Delete on the only, empty element keeps it.
    await type(0, "");
    await press(paragraphs()[0], "Delete");
    await sleep(50);
    expect(paragraphs()).toHaveLength(1);
  });

  it("deletes a selection that spans several elements", async () => {
    await setup();
    await writeTwoScenes();
    const [first, , third] = paragraphs();
    const range = document.createRange();
    range.setStart(first.firstChild!, 4);
    range.setEnd(third.firstChild!, 4);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    await press(first, "Delete");
    await waitFor(() => paragraphs().length === 1);
    await waitFor(() => texts()[0] === "INT. GARDEN - DAY");
  });

  it("replaces a selection that spans several elements with a typed character", async () => {
    await setup();
    await writeTwoScenes();
    const [first, second] = paragraphs();
    selectAcross(first, 4, second, 3);
    const event = new KeyboardEvent("keydown", { key: "X", bubbles: true, cancelable: true });
    first.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    await waitFor(() => paragraphs().length === 2);
    await waitFor(() => texts()[0] === "INT.X cooks.");
    expect(texts()[1]).toBe("EXT. GARDEN - DAY");
  });

  it("leaves shortcuts over a selection that spans elements to the browser", async () => {
    await setup();
    await writeTwoScenes();
    const [first, second] = paragraphs();
    selectAcross(first, 4, second, 3);
    const event = new KeyboardEvent("keydown", {
      key: "k",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    first.dispatchEvent(event);
    await settle();
    expect(event.defaultPrevented).toBe(false);
    expect(paragraphs()).toHaveLength(3);
  });

  it("styles a selection that spans elements with Ctrl+B instead of the browser's bold", async () => {
    await setup();
    await writeTwoScenes();
    const [first, second] = paragraphs();
    selectAcross(first, 4, second, 3);
    const event = new KeyboardEvent("keydown", {
      key: "b",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    first.dispatchEvent(event);
    await settle();
    expect(event.defaultPrevented).toBe(true);
    expect(paragraphs()).toHaveLength(3);
    await waitFor(() => paragraphs()[1].querySelector("[data-text-style='bold']") !== null);
    expect(paragraphs()[1].querySelector("[data-text-style='bold']")?.textContent).toBe("Ann");
  });

  it("selects every paragraph with Select All, so typing replaces the whole script", async () => {
    await setup();
    await writeTwoScenes();
    const [, second] = paragraphs();
    placeCaret(second, 2);
    await press(second, "a", { ctrlKey: true });
    expect(String(window.getSelection())).toContain("Ann cooks.");
    await press(second, "N");
    await waitFor(() => paragraphs().length === 1);
    expect(texts()).toEqual(["N"]);
  });

  it("cuts a selection that spans several elements out of the document", async () => {
    await setup();
    await writeTwoScenes();
    const [first, , third] = paragraphs();
    selectAcross(first, 4, third, 4);
    const data: Record<string, string> = {};
    const event = new Event("cut", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", {
      value: { setData: (format: string, value: string) => (data[format] = value) },
    });
    first.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(data["text/plain"]).toContain("Ann cooks.");
    await waitFor(() => paragraphs().length === 1);
    await waitFor(() => texts()[0] === "INT. GARDEN - DAY");
  });

  // Select All starts the range on the first paragraph's wrapper rather than in its text.
  const selectAll = () => {
    const all = paragraphs();
    const first = all[0];
    const last = all[all.length - 1];
    const wrapper = first.parentElement!;
    const range = document.createRange();
    range.setStart(wrapper, [...wrapper.childNodes].indexOf(first));
    range.setEnd(last.firstChild!, last.textContent!.length);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
  };

  it("replaces the whole page with a typed character after Select All", async () => {
    await setup();
    await writeTwoScenes();
    selectAll();
    const event = new KeyboardEvent("keydown", { key: "N", bubbles: true, cancelable: true });
    paragraphs()[0].dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    await waitFor(() => paragraphs().length === 1);
    await waitFor(() => texts()[0] === "N");
    // The caret stays in the remaining paragraph so the next keys keep typing.
    await waitFor(() => document.activeElement === editable());
    expect(window.getSelection()!.anchorNode?.parentElement).toBe(paragraphs()[0]);
    expect(window.getSelection()!.anchorOffset).toBe(1);
  });

  it("cuts the whole page out of the document after Select All", async () => {
    await setup();
    await writeTwoScenes();
    selectAll();
    const data: Record<string, string> = {};
    const event = new Event("cut", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", {
      value: { setData: (format: string, value: string) => (data[format] = value) },
    });
    paragraphs()[0].dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(data["text/plain"]).toContain("Ann cooks.");
    expect(data["text/plain"]).toContain("EXT. GARDEN - DAY");
    await waitFor(() => paragraphs().length === 1);
    await waitFor(() => texts()[0] === "");
  });

  it("cuts within one element through the document, with Write's clipboard HTML", async () => {
    await setup();
    await writeTwoScenes();
    placeCaret(paragraphs()[0], 0, 4);
    const clipboard: Record<string, string> = {};
    const event = Object.assign(new Event("cut", { bubbles: true, cancelable: true }), {
      clipboardData: {
        getData: (type: string) => clipboard[type] ?? "",
        setData: (type: string, value: string) => {
          clipboard[type] = value;
        },
      },
    });
    paragraphs()[0].dispatchEvent(event);
    await settle();
    expect(event.defaultPrevented).toBe(true);
    expect(clipboard["text/html"]).toContain('data-screenplay-type="scene-heading"');
    expect(paragraphs()).toHaveLength(3);
    await waitFor(() => !texts()[0].startsWith("INT."));
  });

  it("deletes a selection that spans elements before Enter breaks the line", async () => {
    await setup();
    await writeTwoScenes();
    const [first, second] = paragraphs();
    selectAcross(first, 4, second, 3);
    await press(first, "Enter");
    await waitFor(() => paragraphs().length === 2);
    await waitFor(() => texts()[0] === "INT.\n cooks.");
  });

  it("deletes a selection that spans to an element's end before Enter starts a new element", async () => {
    await setup();
    await writeTwoScenes();
    const [first, second] = paragraphs();
    selectAcross(first, 4, second, "Ann cooks.".length);
    await press(first, "Enter");
    await waitFor(() => texts().join("|") === "INT.||EXT. GARDEN - DAY");
    expect(types()).toEqual(["scene-heading", "action", "scene-heading"]);
  });

  it("copies a multi-element selection as screenplay-formatted text and HTML", async () => {
    await setup();
    await writeTwoScenes();
    const [first, second] = paragraphs();
    const range = document.createRange();
    range.setStart(first.firstChild!, 0);
    range.setEnd(second.firstChild!, 3);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    const data: Record<string, string> = {};
    const event = new Event("copy", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", {
      value: { setData: (format: string, value: string) => (data[format] = value) },
    });
    first.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(data["text/plain"]).toContain("INT. KITCHEN - NIGHT");
    expect(data["text/plain"]).toContain("Ann");
    expect(data["text/html"]).toContain("text-transform:uppercase;margin-top:28px");
    expect(data["text/html"]).toContain(">Ann</div>");
  });

  it("changes element types from the element picker and adds elements from the toolbar", async () => {
    await setup();
    await type(0, "INT. HALL - DAY");
    const select = host.querySelector<HTMLSelectElement>(".element-type-select")!;
    await change(select, "transition");
    await waitFor(() => types()[0] === "transition");

    await openMenu(button(/Element$/, host));
    await click(menuItem("Character"));
    await waitFor(() => types()[1] === "character");

    await click(button(/Add screenplay element/, host));
    await waitFor(() => types()[2] === "action");
  });

  it("undoes and redoes with the toolbar and keyboard shortcuts", async () => {
    await setup();
    await type(0, "INT. LAB - NIGHT");
    await sleep(600);
    const undo = button(/Undo/, host);
    await waitFor(() => !undo.disabled);
    await click(undo);
    await waitFor(() => texts()[0] === "");
    const redo = button(/Redo/, host);
    await waitFor(() => !redo.disabled);
    await click(redo);
    await waitFor(() => texts()[0] === "INT. LAB - NIGHT");

    await press(document.body, "z", { ctrlKey: true });
    await waitFor(() => texts()[0] === "");
    await press(document.body, "z", { ctrlKey: true, shiftKey: true });
    await waitFor(() => texts()[0] === "INT. LAB - NIGHT");
    await press(document.body, "z", { metaKey: true });
    await waitFor(() => texts()[0] === "");
    await press(document.body, "y", { ctrlKey: true });
    await waitFor(() => texts()[0] === "INT. LAB - NIGHT");

    // Shortcuts typed into a form field belong to that field.
    await press(host.querySelector(".document-title__input")!, "z", { ctrlKey: true });
    await sleep(50);
    expect(texts()[0]).toBe("INT. LAB - NIGHT");
  });
});

describe("pasting and edit guards", () => {
  const paste = (target: Element, data: { html?: string; text?: string }) => {
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", {
      value: {
        getData: (format: string) =>
          format === "text/html"
            ? (data.html ?? "")
            : format === "text/plain"
              ? (data.text ?? "")
              : "",
      },
    });
    target.dispatchEvent(event);
    return event;
  };
  const caretParagraph = () => {
    const node = window.getSelection()?.anchorNode;
    const element = node instanceof Element ? node : node?.parentElement;
    return element?.closest<HTMLElement>(".paragraph-editor")?.dataset.paragraphId;
  };
  // The paragraph the caret is in and its text offset there, once it has settled at `offset`.
  const caretAt = (paragraph: () => HTMLElement, offset: number) =>
    waitFor(() => {
      const selection = window.getSelection()!;
      if (!selection.rangeCount || caretParagraph() !== paragraph().dataset.paragraphId)
        return false;
      const range = document.createRange();
      range.setStart(paragraph(), 0);
      range.setEnd(selection.anchorNode!, selection.anchorOffset);
      return range.toString().length === offset;
    });
  const copyEvent = (target: Element) => {
    const data: Record<string, string> = {};
    const event = new Event("copy", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", {
      value: { setData: (format: string, value: string) => (data[format] = value) },
    });
    target.dispatchEvent(event);
    return { event, data };
  };

  it("pastes plain text into one element at the caret", async () => {
    await setup();
    await type(0, "INT. KITCHEN");
    const first = paragraphs()[0];
    placeCaret(first, 4, 12);
    const event = paste(first, { text: " GARDEN" });
    expect(event.defaultPrevented).toBe(true);
    await waitFor(() => texts()[0] === "INT. GARDEN");
    expect(paragraphs()).toHaveLength(1);
    await caretAt(() => paragraphs()[0], "INT. GARDEN".length);
  });

  it("pastes Write's copied elements into one element and focuses the last new element", async () => {
    await setup();
    await type(0, "Hello world");
    const first = paragraphs()[0];
    placeCaret(first, 5);
    const html = formatScreenplayClipboardHtml([
      { type: "scene-heading", text: "INT. HALL" },
      { type: "character", text: "ANN" },
    ]);
    paste(first, { html, text: "INT. HALL\nANN" });
    await waitFor(() => texts().join("|") === "HelloINT. HALL|ANN world");
    expect(types()).toEqual(["scene-heading", "character"]);
    await caretAt(() => paragraphs()[1], "ANN".length);
  });

  it("pastes over a selection that spans elements, joining them around the pasted text", async () => {
    await setup();
    await writeTwoScenes();
    const [first, , third] = paragraphs();
    selectAcross(first, 4, third, 4);
    const event = paste(first, { text: "X" });
    expect(event.defaultPrevented).toBe(true);
    await waitFor(() => paragraphs().length === 1);
    await waitFor(() => texts()[0] === "INT.X GARDEN - DAY");
    await caretAt(() => paragraphs()[0], "INT.X".length);
  });

  it("pastes several lines over a selection that spans elements into new elements", async () => {
    await setup();
    await writeTwoScenes();
    const [first, second] = paragraphs();
    selectAcross(first, 4, second, 3);
    const html = formatScreenplayClipboardHtml([
      { type: "scene-heading", text: " PORCH" },
      { type: "action", text: "Bo waits." },
    ]);
    paste(first, { html, text: " PORCH\nBo waits." });
    await waitFor(() => texts().join("|") === "INT. PORCH|Bo waits. cooks.|EXT. GARDEN - DAY");
    await caretAt(() => paragraphs()[1], "Bo waits.".length);
  });

  it("swallows a paste outside any element without changing the document", async () => {
    await setup();
    await type(0, "INT. KITCHEN");
    window.getSelection()!.removeAllRanges();
    const event = paste(editable(), { text: "IGNORED" });
    expect(event.defaultPrevented).toBe(true);
    await settle();
    expect(texts()).toEqual(["INT. KITCHEN"]);
  });

  it("leaves pasting, typing, and input to the browser outside Write mode", async () => {
    await setup();
    await type(0, "INT. KITCHEN");
    await click(button("Annotate", host));
    await waitFor(() => host.querySelector("textarea[data-paragraph-id]"));
    const event = paste(editable(), { text: "IGNORED" });
    expect(event.defaultPrevented).toBe(false);
    const key = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    editable().dispatchEvent(key);
    expect(key.defaultPrevented).toBe(false);
    editable().dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    await click(button("Write", host));
    await waitFor(() => paragraphs()[0]);
    expect(texts()).toEqual(["INT. KITCHEN"]);
  });

  it("does nothing on Enter while an IME is composing", async () => {
    await setup();
    await type(0, "INT. KITCHEN");
    placeCaret(paragraphs()[0], 4);
    const event = new KeyboardEvent("keydown", {
      key: "Enter",
      isComposing: true,
      bubbles: true,
      cancelable: true,
    });
    paragraphs()[0].dispatchEvent(event);
    await settle();
    expect(event.defaultPrevented).toBe(false);
    expect(texts()).toEqual(["INT. KITCHEN"]);
  });

  it("leaves typing over a selection that spans elements to the IME while composing", async () => {
    await setup();
    await writeTwoScenes();
    const [first, second] = paragraphs();
    selectAcross(first, 4, second, 3);
    const event = new KeyboardEvent("keydown", {
      key: "X",
      isComposing: true,
      bubbles: true,
      cancelable: true,
    });
    first.dispatchEvent(event);
    await settle();
    expect(event.defaultPrevented).toBe(false);
    expect(paragraphs()).toHaveLength(3);
  });

  it("ignores keys and input that resolve to no element", async () => {
    await setup();
    await type(0, "INT. KITCHEN");
    window.getSelection()!.removeAllRanges();
    const key = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    editable().dispatchEvent(key);
    editable().dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    expect(key.defaultPrevented).toBe(false);
    expect(texts()).toEqual(["INT. KITCHEN"]);
  });

  it("syncs input from an element when the selection lies elsewhere", async () => {
    await setup();
    await type(0, "INT. KITCHEN");
    const first = paragraphs()[0];
    first.textContent = "INT. HALL";
    window.getSelection()!.removeAllRanges();
    first.dispatchEvent(new Event("input", { bubbles: true }));
    await waitFor(() => texts()[0] === "INT. HALL");
  });

  it("leaves copying an empty selection to the browser", async () => {
    await setup();
    await type(0, "INT. KITCHEN");
    window.getSelection()!.removeAllRanges();
    const { event, data } = copyEvent(editable());
    expect(event.defaultPrevented).toBe(false);
    expect(data).toEqual({});
  });
});

describe("annotating", () => {
  it("adds signed comment and replacement notes from a text selection", async () => {
    await setup();
    await type(0, "INT. KITCHEN - NIGHT");
    await click(button("Annotate", host));
    await waitFor(() => host.querySelector("textarea[data-paragraph-id]"));
    expect(host.querySelector(".writing-hint")?.textContent).toBe(
      "Select text and add signed notes",
    );

    // An empty selection does nothing.
    selectInTextarea(0, 2, 2);
    await sleep(50);
    expect(document.querySelector("[role=dialog]")).toBeNull();

    selectInTextarea(0, 5, 12);
    const commentDialog = await dialog();
    expect(commentDialog.textContent).toContain("Add comment note");
    expect(commentDialog.textContent).toContain("“KITCHEN”");
    const note = commentDialog.querySelector("textarea")!;
    await change(note, "Make it a diner");
    await press(note, "Enter");
    await noDialog();
    await waitFor(() => host.querySelector(".note-card"));
    expect(host.querySelector(".note-card blockquote")?.textContent).toBe("KITCHEN");
    expect(host.querySelector(".note-card")?.textContent).toContain("Make it a diner");
    expect(host.querySelector(".annotation-comment")?.textContent).toBe("KITCHEN");

    await click(await findButton("Replace"));
    selectInTextarea(0, 15, 20);
    const replaceDialog = await dialog();
    expect(replaceDialog.textContent).toContain("Suggest replacement");
    await change(replaceDialog.querySelector("input")!, "DAY");
    await click(button("Sign and add", replaceDialog));
    await noDialog();
    await waitFor(() => host.querySelectorAll(".note-card").length === 2);
    expect(host.querySelector(".note-card .replacement")?.textContent).toBe("→ DAY");
    // Every signed change, including both notes, passes the provenance audit.
    await waitFor(() => {
      const [, valid, total] = /(\d+)\/(\d+)/.exec(
        host.querySelector(".audit-stamp strong")!.textContent!,
      )!;
      return Number(total) >= 2 && valid === total;
    });
    expect(host.querySelector(".audit-stamp .verified")).not.toBeNull();

    // Escape dismisses the dialog without adding a note.
    await click(await findButton("Highlight"));
    selectInTextarea(0, 0, 3);
    const highlightDialog = await dialog();
    await press(highlightDialog.querySelector("textarea")!, "Escape");
    await noDialog();
    expect(host.querySelectorAll(".note-card")).toHaveLength(2);

    // Notes can be hidden in write mode and removed by their author.
    await click(button("Write", host));
    await waitFor(() => host.querySelector(".has-annotation-backdrop"));
    await click(button("Hide notes", host));
    await waitFor(() => !host.querySelector(".has-annotation-backdrop"));
    await click(await findButton("Show notes"));
    await click(await findButton("Remove"));
    await waitFor(() => host.querySelectorAll(".note-card").length === 1);
  });

  it("annotates a selection that spans several elements", async () => {
    await setup();
    await writeTwoScenes();
    await click(button("Annotate", host));
    await click(await findButton("Strike"));
    const roots = await waitFor(() => {
      const found = host.querySelectorAll<HTMLElement>(".annotation-selectable");
      return found.length === 3 && found;
    });
    const range = document.createRange();
    range.setStart(roots[0].firstChild!, 15);
    range.setEnd(roots[1].firstChild!, 3);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    roots[1].dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));

    const strikeDialog = await dialog();
    expect(strikeDialog.textContent).toContain("“NIGHT Ann”");
    await press(strikeDialog.querySelector("textarea")!, "Enter");
    await noDialog();
    await waitFor(() => host.querySelectorAll(".note-card").length === 2);
    expect(
      [...host.querySelectorAll(".note-card blockquote")].map((q) => q.textContent).sort(),
    ).toEqual(["Ann", "NIGHT"]);
    // The annotated element now shows the marked segment.
    await waitFor(() => host.querySelector(".annotation-selectable .annotation-strikethrough"));
  });

  it("opens the note dialog once for a selection made without a mouseup (#393)", async () => {
    await setup();
    await writeTwoScenes();
    await click(button("Annotate", host));
    const roots = await waitFor(() => {
      const found = host.querySelectorAll<HTMLElement>(".annotation-selectable");
      return found.length === 3 && found;
    });
    // Touch handles and the keyboard change the selection without firing a mouseup.
    const selectQuietly = (start: number, end: number) => {
      window
        .getSelection()!
        .setBaseAndExtent(roots[1].firstChild!, start, roots[1].firstChild!, end);
      document.dispatchEvent(new Event("selectionchange"));
    };
    selectQuietly(0, 3);
    const noteDialog = await dialog();
    expect(noteDialog.textContent).toContain("“Ann”");
    // Selection events while the dialog is open, and the same selection after it closes, do not
    // reopen it.
    selectQuietly(1, 2);
    await new Promise((resolve) => setTimeout(resolve, 800));
    await press(noteDialog.querySelector("textarea")!, "Escape");
    await noDialog();
    selectQuietly(0, 3);
    await new Promise((resolve) => setTimeout(resolve, 800));
    expect(document.querySelector("[role=dialog]")).toBeNull();
    // Clearing the selection lets the same text open the dialog again.
    window.getSelection()!.removeAllRanges();
    document.dispatchEvent(new Event("selectionchange"));
    await new Promise((resolve) => setTimeout(resolve, 800));
    selectQuietly(0, 3);
    expect((await dialog()).textContent).toContain("“Ann”");
  });
});

describe("versions", () => {
  it("saves versions, previews an older one with a diff, and edits from it", async () => {
    await setup();
    await type(0, "INT. OFFICE - DAY");
    await click(button(/^History/, host));
    await waitFor(() => host.querySelector(".history-card--working"));
    expect(host.querySelector(".history-card--working")?.textContent).toContain("Initial Version");

    await click(button(/Save signed version/, host));
    const saveDialog = await dialog();
    await change(saveDialog.querySelector("input")!, "First pass");
    await click(button("Save version", saveDialog));
    await noDialog();
    await waitFor(() => host.querySelectorAll("button.history-card").length === 1);
    expect(host.querySelector("button.history-card")?.textContent).toContain(
      "Current Saved Version",
    );
    // The "What changed?" message labels the version it was saved with.
    expect(host.querySelector("button.history-card .history-card__message")?.textContent).toBe(
      "First pass",
    );

    await type(0, "INT. OFFICE - NIGHT");
    await waitFor(() =>
      host.querySelector(".history-card--working")?.textContent?.includes("Based on v0"),
    );
    // Ctrl+S saves the next version from anywhere outside a dialog.
    await press(document.body, "s", { ctrlKey: true });
    await waitFor(() => host.querySelectorAll("button.history-card").length === 2);
    const cards = () => [...host.querySelectorAll<HTMLButtonElement>("button.history-card")];
    expect(cards()[1].textContent).toContain("Initial Version");
    expect(cards()[0].querySelector(".history-card__message")?.textContent).toBe(
      "Saved with keyboard shortcut",
    );

    const older = [...host.querySelectorAll<HTMLButtonElement>("button.history-card")].find(
      (card) => !card.classList.contains("is-current"),
    )!;
    await click(older);
    await waitFor(() => host.querySelector(".history-preview-bar"));
    expect(host.querySelector(".history-preview-bar")?.textContent).toContain("Viewing v0");
    expect(host.querySelector(".version-diff__removed")?.textContent).toBe("NIGHT");
    expect(host.querySelector(".version-diff__added")?.textContent).toBe("DAY");
    expect(button(/Undo/, host).disabled).toBe(true);

    await click(button("Return to current version", host));
    await waitFor(() => !host.querySelector(".history-preview-bar"));
    expect(texts()[0]).toBe("INT. OFFICE - NIGHT");

    // Previewing the current version is the same as not previewing.
    await click(host.querySelector<HTMLButtonElement>("button.history-card.is-current")!);
    await sleep(100);
    expect(host.querySelector(".history-preview-bar")).toBeNull();

    await click(
      [...host.querySelectorAll<HTMLButtonElement>("button.history-card")].find(
        (card) => !card.classList.contains("is-current"),
      )!,
    );
    await findButton("Edit from here");
    await click(button("Edit from here", host));
    await waitFor(() => !host.querySelector(".history-preview-bar"));
    await waitFor(() => texts()[0] === "INT. OFFICE - DAY");
    // v0 is current again, and v1 is listed as the version that followed it.
    await waitFor(() => cards()[0].textContent?.startsWith("v0"));
    expect(cards()[1].textContent).toContain("After v0");
  });

  it("lists the previewed version's scenes and notes while previewing it", async () => {
    await setup();
    await type(0, "INT. HOUSE - DAY");
    await click(button("Annotate", host));
    await waitFor(() => host.querySelector("textarea[data-paragraph-id]"));
    selectInTextarea(0, 5, 10);
    const noteDialog = await dialog();
    await change(noteDialog.querySelector("textarea")!, "Whose house?");
    await press(noteDialog.querySelector("textarea")!, "Enter");
    await noDialog();
    await waitFor(() => host.querySelectorAll(".note-card").length === 1);
    await press(document.body, "s", { ctrlKey: true });
    await click(button(/^History/, host));
    await waitFor(() => host.querySelectorAll("button.history-card").length === 1);
    await click(button(/^Notes/, host));

    // v1 renames the scene and adds a second note.
    await click(button("Write", host));
    await type(0, "INT. HOUSE - DAY LATER");
    await click(button("Annotate", host));
    await waitFor(() => host.querySelector("textarea[data-paragraph-id]"));
    selectInTextarea(0, 17, 22);
    const laterDialog = await dialog();
    await change(laterDialog.querySelector("textarea")!, "How much later?");
    await press(laterDialog.querySelector("textarea")!, "Enter");
    await noDialog();
    await waitFor(() => host.querySelectorAll(".note-card").length === 2);
    await click(button(/^History/, host));
    await waitFor(() =>
      host.querySelector(".history-card--working")?.textContent?.includes("Based on v0"),
    );
    await press(document.body, "s", { ctrlKey: true });
    await waitFor(() => host.querySelectorAll("button.history-card").length === 2);

    const sceneLabels = () =>
      [...host.querySelectorAll(".scene-panel .scene-list-item button")].map((scene) =>
        scene.textContent?.slice(2),
      );
    const notesTab = () => button(/^Notes/, host);
    expect(sceneLabels()).toEqual(["INT. HOUSE - DAY LATER"]);

    await click(
      [...host.querySelectorAll<HTMLButtonElement>("button.history-card")].find(
        (card) => !card.classList.contains("is-current"),
      )!,
    );
    await waitFor(() => host.querySelector(".history-preview-bar"));
    expect(host.querySelector(".history-preview-bar")?.textContent).toContain("Viewing v0");
    expect(sceneLabels()).toEqual(["INT. HOUSE - DAY"]);
    expect(notesTab().textContent).toContain("1");
    await click(notesTab());
    expect(
      [...host.querySelectorAll(".note-card blockquote")].map((quote) => quote.textContent),
    ).toEqual(["HOUSE"]);
    // A previewed note is read-only, like the previewed pages.
    expect(host.querySelector(".note-card .note-remove")).toBeNull();

    await click(button("Return to current version", host));
    await waitFor(() => !host.querySelector(".history-preview-bar"));
    expect(sceneLabels()).toEqual(["INT. HOUSE - DAY LATER"]);
    await waitFor(() => host.querySelectorAll(".note-card").length === 2);
    expect(notesTab().textContent).toContain("2");
    expect(host.querySelector(".note-card .note-remove")).not.toBeNull();
  });

  it("shows an empty history and saves versions from the document menu", async () => {
    await setup();
    await click(button(/^History/, host));
    // A draft without saved versions always has unsaved changes to save.
    expect(host.querySelector(".history-card--working")?.textContent).toContain("Initial Version");
    await openMenu(button("Document menu", host));
    await click(menuItem("Save version"));
    const saveDialog = await dialog();
    await click(button("Cancel", saveDialog));
    await noDialog();
    await click(button(/^Notes/, host));
    expect(host.querySelector(".provenance-feed")?.textContent).toContain("No notes on this draft");
  });
});

describe("document details and scripts", () => {
  it("renames the screenplay from the title field and reverts on Escape", async () => {
    await setup();
    const title = host.querySelector<HTMLInputElement>(".document-title__input")!;
    await change(title, "Night Shift");
    await press(title, "Enter");
    title.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    await click(button(/^Scripts/, host));
    await waitFor(() =>
      host.querySelector(".script-list .is-active")?.textContent?.includes("Night Shift"),
    );

    await change(title, "Typo");
    await press(title, "Escape");
    await waitFor(() => title.value === "Night Shift");
  });

  it("edits the logline and up to two genres", async () => {
    await setup();
    await click(button("Edit screenplay details", host));
    let details = await dialog();
    await click(button("Drama", details));
    await click(button("Horror", details));
    await waitFor(() => button("Comedy", details).disabled);
    await click(button("Horror", details));
    await waitFor(() => !button("Western", details).disabled);
    await click(button("Western", details));
    expect(details.textContent).toContain("2/2 selected");
    await change(details.querySelector("textarea")!, "A cook hides a secret.");
    expect(details.textContent).toContain("22/1000");
    await click(button("Save details", details));
    await noDialog();

    await waitFor(() => host.querySelector(".document-logline"));
    expect(host.querySelector(".document-logline")?.textContent).toBe("A cook hides a secret.");
    expect([...host.querySelectorAll(".document-genre")].map((genre) => genre.textContent)).toEqual(
      ["Drama", "Western"],
    );
    expect(host.querySelector(".app-shell")?.classList).toContain("has-document-logline");

    // Each genre chip and the logline reopen the details with the saved values.
    await click(button("Edit Drama screenplay details", host));
    details = await dialog();
    expect(details.querySelector("textarea")!.value).toBe("A cook hides a secret.");
    await click(button("Cancel", details));
    await noDialog();
    await click(host.querySelector<HTMLButtonElement>(".document-logline")!);
    await dialog();
  });

  it("creates scripts, cancels the dialog, and switches between scripts", async () => {
    await setup();
    await type(0, "INT. FIRST - DAY");
    await click(button(/^Scripts/, host));
    await click(button(/New script/, host.querySelector(".script-list")!));
    let created = await dialog();
    await click(button("Cancel", created));
    await noDialog();

    await click(host.querySelector<HTMLButtonElement>(".new-script-button")!);
    created = await dialog();
    await change(created.querySelector("input")!, "Second Script");
    await click(button("Create blank script", created));
    await noDialog();
    await waitFor(() =>
      host.querySelector(".script-list .is-active")?.textContent?.includes("Second Script"),
    );
    await waitFor(() => paragraphs().length === 1 && texts()[0] === "");

    const scripts = () => [
      ...host.querySelectorAll<HTMLButtonElement>(".script-list button:not(.script-list__new)"),
    ];
    expect(
      scripts().find((script) => !script.classList.contains("is-active"))?.textContent,
    ).toContain("DRAFT");
    // Clicking the open script keeps it open.
    await click(scripts().find((script) => script.classList.contains("is-active"))!);
    await click(scripts().find((script) => !script.classList.contains("is-active"))!);
    await waitFor(() => texts()[0] === "INT. FIRST - DAY");
  });

  it("reopens the last-open script after a reload, unless a share link names a room", async () => {
    const title = () => host.querySelector<HTMLInputElement>(".document-title__input")?.value;
    const reload = async (hash = "") => {
      handle?.unmount();
      host.remove();
      location.hash = hash;
      await setup();
    };
    await setup();
    await click(host.querySelector<HTMLButtonElement>(".new-script-button")!);
    const created = await dialog();
    await change(created.querySelector("input")!, "Beta");
    await click(button("Create blank script", created));
    await noDialog();
    await waitFor(() => title() === "Beta");

    await reload();
    await waitFor(() => title() === "Beta");

    handle?.unmount();
    host.remove();
    location.hash = "room=shared-room";
    await setup(undefined, { joining: true });
    await waitFor(() => title() && title() !== "Beta");
  });
});

describe("layout", () => {
  it("toggles the side panels, remembers them, and collapses scenes on narrow screens", async () => {
    const listeners: Array<(event: MediaQueryListEvent) => void> = [];
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query) =>
        ({
          matches: false,
          media: query,
          addEventListener: (_: string, listener: (event: MediaQueryListEvent) => void) =>
            listeners.push(listener),
          removeEventListener: () => undefined,
        }) as unknown as MediaQueryList,
    );
    await setup();
    const shell = host.querySelector(".app-shell")!;
    await click(button("Hide left panel", host));
    await click(button("Hide right panel", host));
    await waitFor(() => shell.classList.contains("is-notes-collapsed"));
    expect(shell.classList).toContain("is-scenes-collapsed");
    expect(JSON.stringify(localStorage)).toMatch(/scenesCollapsed.*true/);
    await click(button("Show left panel", host));
    await click(button("Show right panel", host));
    await waitFor(() => !shell.classList.contains("is-scenes-collapsed"));

    for (const listener of listeners) listener({ matches: false } as MediaQueryListEvent);
    await sleep(20);
    expect(shell.classList).not.toContain("is-scenes-collapsed");
    for (const listener of listeners) listener({ matches: true } as MediaQueryListEvent);
    await waitFor(() => shell.classList.contains("is-scenes-collapsed"));
    await sleep(20);
    expect(JSON.stringify(localStorage)).toMatch(/scenesCollapsed\\":false/);

    for (const listener of listeners) listener({ matches: false } as MediaQueryListEvent);
    await waitFor(() => !shell.classList.contains("is-scenes-collapsed"));
    expect(JSON.stringify(localStorage)).toMatch(/scenesCollapsed\\":false/);
  });

  it("keeps an explicitly hidden left panel hidden after a phone-width resize", async () => {
    const listeners: Array<(event: MediaQueryListEvent) => void> = [];
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query) =>
        ({
          matches: false,
          media: query,
          addEventListener: (_: string, listener: (event: MediaQueryListEvent) => void) =>
            listeners.push(listener),
          removeEventListener: () => undefined,
        }) as unknown as MediaQueryList,
    );
    await setup();
    const shell = host.querySelector(".app-shell")!;
    await click(button("Hide left panel", host));
    await waitFor(() => shell.classList.contains("is-scenes-collapsed"));

    for (const listener of listeners) listener({ matches: true } as MediaQueryListEvent);
    await sleep(20);
    for (const listener of listeners) listener({ matches: false } as MediaQueryListEvent);
    await sleep(20);
    expect(shell.classList).toContain("is-scenes-collapsed");
    expect(JSON.stringify(localStorage)).toMatch(/scenesCollapsed\\":true/);
  });

  it("keeps notes, history, import, share, and the document menu reachable on a phone", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query) =>
        ({
          matches: query.includes("760px") || query.includes("420px"),
          media: query,
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
        }) as unknown as MediaQueryList,
    );
    // Both panels were left open, but both drawers still start closed on a phone.
    localStorage.setItem(
      "subscript.editor.panel-preferences.v1",
      JSON.stringify({ scenesCollapsed: false, notesCollapsed: false }),
    );
    await setup();
    const shell = host.querySelector(".app-shell")!;
    expect(shell.classList).toContain("is-notes-collapsed");
    expect(shell.classList).toContain("is-scenes-collapsed");
    await click(button("Show left panel", host));
    await waitFor(() => !shell.classList.contains("is-scenes-collapsed"));

    // Opening the notes drawer closes the scenes drawer so they don't cover each other.
    await click(button("Show right panel", host));
    await waitFor(() => !shell.classList.contains("is-notes-collapsed"));
    expect(shell.classList).toContain("is-scenes-collapsed");
    expect(host.querySelector(".provenance-panel")?.textContent).toMatch(/History/i);
    await click(button("Show left panel", host));
    await waitFor(() => shell.classList.contains("is-notes-collapsed"));
    // The notes drawer's state isn't saved over the desktop preference.
    expect(JSON.parse(localStorage.getItem("subscript.editor.panel-preferences.v1")!)).toEqual({
      scenesCollapsed: false,
      notesCollapsed: false,
    });

    await openMenu(button("Document menu", host));
    expect(
      [...document.querySelectorAll("[role=menuitem]")].map((item) => item.textContent),
    ).toEqual([
      "Share draft",
      "Import FDX",
      "Export Final Draft",
      "Export signed archive",
      "Save version",
    ]);
    const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
    const picked = vi.spyOn(input, "click").mockImplementation(() => undefined);
    await click(menuItem("Import FDX"));
    await waitFor(() => picked.mock.calls.length === 1);

    await openMenu(button("Document menu", host));
    await click(menuItem("Share draft"));
    expect((await dialog()).textContent).toMatch(/invite|link/i);
  });

  it("leaves Import FDX and Share draft out of the document menu on wider screens", async () => {
    await setup();
    await openMenu(button("Document menu", host));
    expect(
      [...document.querySelectorAll("[role=menuitem]")].map((item) => item.textContent),
    ).toEqual(["Export Final Draft", "Export signed archive", "Save version"]);
  });

  it("switches between paged and single-page views and highlights the hovered element", async () => {
    await setup();
    await click(button("Single page", host));
    await waitFor(() => host.querySelector(".page-wrap--single"));
    await click(button("Paged view", host));
    await waitFor(() => !host.querySelector(".page-wrap--single"));

    const page = host.querySelector<HTMLElement>(".screenplay-page")!;
    page.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientY: 0 }));
    await waitFor(() => host.querySelector(".paragraph.is-hovered"));
    page.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: document.body }));
    await waitFor(() => !host.querySelector(".paragraph.is-hovered"));
  });

  it("jumps to a scene and reorders scenes by dragging them", async () => {
    await setup();
    await writeTwoScenes();
    const sceneButtons = () => [...host.querySelectorAll<HTMLButtonElement>(".scene-list button")];
    await waitFor(() => sceneButtons().length === 2);
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
    await click(sceneButtons()[0]);
    expect(scrolled).toHaveBeenCalledWith({ behavior: "smooth", block: "center" });

    const drag = (target: Element, name: string, clientY = 0) => {
      const event = new MouseEvent(name, { bubbles: true, cancelable: true, clientY });
      Object.defineProperty(event, "dataTransfer", {
        value: { setData: () => undefined, effectAllowed: "" },
      });
      target.dispatchEvent(event);
    };
    // Escape cancels a drag.
    drag(sceneButtons()[1], "dragstart");
    await waitFor(() => host.querySelector(".is-dragging"));
    await press(document.body, "Escape");
    await waitFor(() => !host.querySelector(".is-dragging"));
    drag(sceneButtons()[1], "dragstart");
    drag(sceneButtons()[1], "dragend");
    await waitFor(() => !host.querySelector(".is-dragging"));

    // Dropping the second scene on the top half of the first moves it before the first.
    drag(sceneButtons()[1], "dragstart");
    await waitFor(() => host.querySelector(".is-dragging"));
    drag(sceneButtons()[0], "dragover", -1);
    await waitFor(() => host.querySelector(".scene-drop-indicator"));
    drag(sceneButtons()[0], "dragover", 1);
    drag(sceneButtons()[1], "dragover", 1);
    await waitFor(() => host.querySelector(".scene-list > .scene-drop-indicator"));
    drag(sceneButtons()[0], "dragover", -1);
    await waitFor(() => host.querySelector(".scene-list-item > .scene-drop-indicator"));
    drag(sceneButtons()[0], "drop");
    await waitFor(() => texts()[0] === "EXT. GARDEN - DAY");
    expect(texts()).toEqual(["EXT. GARDEN - DAY", "INT. KITCHEN - NIGHT", "Ann cooks."]);
    // Dragging over a scene without an active drag does nothing.
    drag(sceneButtons()[0], "dragover");
    expect(host.querySelector(".scene-drop-indicator")).toBeNull();
  });
});

describe("collaboration", () => {
  const collaborator = (clientId: number, state: AwarenessState) =>
    providers.at(-1)!.awareness.setRemoteState(clientId, {
      author: { id: `peer-${clientId}`, name: `Peer ${clientId}`, color: "rgb(1, 2, 3)" },
      ...state,
    });

  it("shares the draft through a room link and shows collaborators' presence", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    await setup();
    await type(0, "INT. DINER - NIGHT");
    expect(host.querySelector(".connection")?.textContent).toContain("Local only");

    await click(button("Share draft", host));
    const shareDialog = await dialog();
    const room = new URLSearchParams(location.hash.slice(1)).get("room")!;
    expect(room).toMatch(/^[\w-]{32}$/);
    // Relays only see a hash of the secret; the secret itself is the encryption password.
    await waitFor(() => providers.at(-1)?.password === room);
    expect(providers.at(-1)!.room).toBe(await signalingTopicFor(room));
    expect(shareDialog.querySelector<HTMLInputElement>("input")!.value).toContain(`#room=${room}`);
    await click(button("Copy invite link", shareDialog));
    expect(writeText).toHaveBeenCalledWith(location.href);
    await click(button("Done", shareDialog));
    await noDialog();

    // Sharing again keeps the same room.
    await click(button("Share draft", host));
    expect(providers.at(-1)!.room).toBe(await signalingTopicFor(room));
    await click(button("Done", await dialog()));

    const paragraphId = paragraphs()[0].dataset.paragraphId!;
    collaborator(7, { pointer: { x: 0.25, y: 0.5 }, cursor: { paragraphId, anchor: 4, head: 4 } });
    await waitFor(() => host.querySelector(".presence-stack i"));
    expect(host.querySelector(".presence-stack i")?.textContent).toBe("P");
    expect(host.querySelector(".connection")?.textContent).toContain("2 in room");
    const pointer = host.querySelector<HTMLElement>('[aria-label="Peer 7\'s pointer"]')!;
    expect(pointer.style.left).toBe("25%");
    expect(pointer.style.top).toBe("50%");

    // Remote carets are drawn over the read-only annotation view of the element.
    await click(button("Annotate", host));
    await waitFor(() => host.querySelector('[aria-label="Peer 7\'s cursor"]'));
    expect(host.querySelector<HTMLElement>(".remote-caret")!.textContent).toBe("Peer 7");
  });

  it("shows when the room can't reach a signaling relay", async () => {
    await setup();
    await click(button("Share draft", host));
    await click(button("Done", await dialog()));
    const connection = () => host.querySelector(".connection");
    await waitFor(() => connection()?.textContent?.includes("1 in room"));
    expect(connection()?.classList.contains("is-connected")).toBe(true);

    const provider = providers.at(-1)!;
    const [relay] = provider.signalingConns;
    relay.connected = false;
    provider.awareness.emit();
    await waitFor(() => connection()?.textContent?.includes("Connecting…"));
    expect(connection()?.classList.contains("is-connected")).toBe(false);

    // Every relay failed: the room says so instead of looking empty.
    relay.unsuccessfulReconnects = 1;
    await waitFor(() => connection()?.textContent?.includes("Can't reach relay"), 3000);
    expect(connection()?.classList.contains("is-unreachable")).toBe(true);
    expect(connection()?.classList.contains("is-connected")).toBe(false);

    // Collaborators already reached directly keep the room counted while the relay is down.
    collaborator(9, {});
    await waitFor(() => connection()?.textContent?.includes("2 in room"));

    provider.awareness.states.delete(9);
    relay.connected = true;
    relay.unsuccessfulReconnects = 0;
    provider.awareness.emit();
    await waitFor(() => connection()?.textContent?.includes("1 in room"));
  });

  const scriptButtons = () => [
    ...host.querySelectorAll<HTMLButtonElement>(".script-list button:not(.script-list__new)"),
  ];
  const linkedRoom = () => new URLSearchParams(location.hash.slice(1)).get("room");
  const openOtherScript = async () => {
    if (!host.querySelector(".script-list")) await click(button(/^Scripts/, host));
    await waitFor(() => scriptButtons().length === 2);
    await click(scriptButtons().find((script) => !script.classList.contains("is-active"))!);
  };

  it("opens a share link as its own script without merging the local draft into it", async () => {
    await setup();
    await type(0, "EXT. BRAVO OWN DRAFT - NIGHT");
    handle?.unmount();
    host.remove();
    history.replaceState(null, "", "/#room=invite-room");
    await setup(undefined, { joining: true });
    await waitFor(() => providers.length > 0);
    const joined = providers.at(-1)!;
    expect(joined.password).toBe("invite-room");
    // The joined script starts empty, so nothing of the local draft reaches the room.
    await sleep(100);
    expect(joined.doc.getArray("paragraphs").length).toBe(0);
    expect(paragraphs()).toHaveLength(0);

    // The local draft is untouched, and opening it leaves the room.
    await openOtherScript();
    await waitFor(() => texts()[0] === "EXT. BRAVO OWN DRAFT - NIGHT");
    expect(linkedRoom()).toBeNull();
    expect(providers).toHaveLength(1);
  });

  it("reopens the shared script in its room after the sharer reloads", async () => {
    const title = () => host.querySelector<HTMLInputElement>(".document-title__input")?.value;
    await setup();
    await type(0, "INT. PRIVATE DRAFT - DAY");
    await click(host.querySelector<HTMLButtonElement>(".new-script-button")!);
    const created = await dialog();
    await change(created.querySelector("input")!, "Shared One");
    await click(button("Create blank script", created));
    await noDialog();
    await waitFor(() => title() === "Shared One" && texts()[0] === "");
    await type(0, "INT. SHARED - DAY");
    await click(button("Share draft", host));
    await click(button("Done", await dialog()));
    await noDialog();
    const room = linkedRoom()!;
    expect(providers.at(-1)!.password).toBe(room);

    const sharedProviders = providers.length;
    handle?.unmount();
    host.remove();
    await setup();
    await waitFor(() => title() === "Shared One");
    expect(texts()).toEqual(["INT. SHARED - DAY"]);
    await waitFor(() => providers.length === sharedProviders + 1);
    expect(providers.at(-1)!.password).toBe(room);

    // Another script stays local, and sharing it uses a room of its own.
    const joinedProviders = providers.length;
    await openOtherScript();
    await waitFor(() => texts()[0] === "INT. PRIVATE DRAFT - DAY");
    expect(linkedRoom()).toBeNull();
    expect(providers).toHaveLength(joinedProviders);
    await click(button("Share draft", host));
    await click(button("Done", await dialog()));
    await noDialog();
    expect(linkedRoom()).not.toBe(room);
    expect(providers.at(-1)!.password).toBe(linkedRoom());

    // Switching back stays local; sharing it again reuses its own room.
    await openOtherScript();
    await waitFor(() => texts()[0] === "INT. SHARED - DAY");
    expect(linkedRoom()).toBeNull();
    await click(button("Share draft", host));
    await click(button("Done", await dialog()));
    await noDialog();
    expect(linkedRoom()).toBe(room);
    await waitFor(() => providers.at(-1)!.password === room);
  });

  it("leaves the shared room when creating or switching to another script", async () => {
    const room = () => new URLSearchParams(location.hash.slice(1)).get("room");
    const connection = () => host.querySelector(".connection")?.textContent;
    await setup();
    await type(0, "INT. SHARED - DAY");
    await click(button("Share draft", host));
    await click(button("Done", await dialog()));
    const shared = await waitFor(() => providers.find((p) => room() && p.password === room()));

    // Creating a script leaves the room: the fragment goes and the new script stays local.
    await click(host.querySelector<HTMLButtonElement>(".new-script-button")!);
    const created = await dialog();
    await change(created.querySelector("input")!, "Private Script");
    await click(button("Create blank script", created));
    await noDialog();
    await waitFor(() => paragraphs().length === 1 && texts()[0] === "");
    expect(room()).toBeNull();
    expect(shared.destroyed).toBe(true);
    expect(providers.at(-1)).toBe(shared);
    expect(connection()).toContain("Local only");

    // Sharing again, then switching back to the first script, leaves that room too.
    history.replaceState(null, "", `/#mode=edit`);
    await click(button("Share draft", host));
    await click(button("Done", await dialog()));
    const second = await waitFor(() => providers.find((p) => room() && p.password === room()));
    expect(second).not.toBe(shared);
    await click(button(/^Scripts/, host));
    await click(
      [
        ...host.querySelectorAll<HTMLButtonElement>(".script-list button:not(.script-list__new)"),
      ].find((script) => !script.classList.contains("is-active"))!,
    );
    await waitFor(() => texts()[0] === "INT. SHARED - DAY");
    expect(location.hash).toBe("#mode=edit");
    expect(second.destroyed).toBe(true);
    expect(providers.at(-1)).toBe(second);
    expect(connection()).toContain("Local only");
  });

  it("leaves a room joined from an invite link when switching to another script", async () => {
    history.replaceState(null, "", "/#room=writers-room");
    await setup(undefined, { joining: true });
    const joined = await waitFor(() => providers.find((p) => p.password === "writers-room"));
    await click(host.querySelector<HTMLButtonElement>(".new-script-button")!);
    const created = await dialog();
    await change(created.querySelector("input")!, "Solo Script");
    await click(button("Create blank script", created));
    await noDialog();
    await waitFor(() => paragraphs().length === 1 && texts()[0] === "");
    await sleep(100);
    expect(location.hash).toBe("");
    expect(joined.destroyed).toBe(true);
    expect(providers.at(-1)).toBe(joined);
    expect(host.querySelector(".connection")?.textContent).toContain("Local only");
  });

  it("joins the room in the link and publishes the local pointer", async () => {
    history.replaceState(null, "", "/#room=writers-room");
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      callback(0);
      return 1;
    });
    await setup(undefined, { joining: true });
    await waitFor(() => providers.length > 0);
    expect(providers.at(-1)!.room).toBe(await signalingTopicFor("writers-room"));
    expect(providers.at(-1)!.password).toBe("writers-room");
    const local = () => providers.at(-1)!.awareness.getLocalState()!;
    expect(local().author).toMatchObject({ name: expect.any(String) });

    const page = host.querySelector<HTMLElement>(".screenplay-page")!;
    vi.spyOn(page, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 200, 100));
    const move = (pointerType: string, clientX: number, clientY: number) => {
      const event = new MouseEvent("pointermove", { bubbles: true, clientX, clientY });
      Object.defineProperty(event, "pointerType", { value: pointerType });
      page.dispatchEvent(event);
    };
    move("touch", 50, 50);
    expect(local().pointer).toBeUndefined();
    move("mouse", 50, 150);
    expect(local().pointer).toEqual({ x: 0.25, y: 1, page: 0 });
    page.dispatchEvent(
      new MouseEvent("pointerout", { bubbles: true, relatedTarget: document.body }),
    );
    expect(local().pointer).toBeNull();
  });

  it("publishes the latest pointer once per frame, with its page, and drops it on leave (#428)", async () => {
    history.replaceState(null, "", "/#room=writers-room");
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      frames.push(callback);
      return frames.length;
    });
    const cancelled = vi.spyOn(window, "cancelAnimationFrame");
    await setup(undefined, { joining: true });
    await waitFor(() => providers.length > 0);
    const local = () => providers.at(-1)!.awareness.getLocalState()!;
    const runFrames = () => frames.splice(0).forEach((callback) => callback(0));

    const page = host.querySelector<HTMLElement>(".screenplay-page")!;
    vi.spyOn(page, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 200, 100));
    const move = (clientX: number, clientY: number) => {
      const event = new MouseEvent("pointermove", { bubbles: true, clientX, clientY });
      Object.defineProperty(event, "pointerType", { value: "mouse" });
      page.dispatchEvent(event);
    };
    move(20, 10);
    move(100, 50);
    expect(frames).toHaveLength(1);
    runFrames();
    expect(local().pointer).toEqual({ x: 0.5, y: 0.5, page: 0 });

    // Leaving before the next frame clears the pointer, and the pending publish never lands.
    move(150, 50);
    const pending = frames.length;
    page.dispatchEvent(
      new MouseEvent("pointerout", { bubbles: true, relatedTarget: document.body }),
    );
    expect(cancelled).toHaveBeenCalledWith(pending);
    expect(local().pointer).toBeNull();
    runFrames();
    expect(local().pointer).toBeNull();
  });

  it("joins the room of an invite link pasted into the open tab", async () => {
    const title = () => host.querySelector<HTMLInputElement>(".document-title__input")?.value;
    const connection = () => host.querySelector(".connection")?.textContent;
    await setup();
    await click(host.querySelector<HTMLButtonElement>(".new-script-button")!);
    const created = await dialog();
    await change(created.querySelector("input")!, "Beta");
    await click(button("Create blank script", created));
    await noDialog();
    await waitFor(() => title() === "Beta");
    expect(connection()).toContain("Local only");

    // Only the fragment changes, so the page doesn't reload; the app still joins the room.
    location.hash = "room=pasted-room";
    await waitFor(() => providers.at(-1)?.password === "pasted-room");
    await waitFor(() => title() && title() !== "Beta");
    await waitFor(() => !connection()?.includes("Local only"));
    expect(providers).toHaveLength(1);

    // Another invite link moves to that room.
    location.hash = "room=next-room";
    await waitFor(() => providers.at(-1)?.password === "next-room");
    expect(providers).toHaveLength(2);
  });

  it("rejoins the open script's room from its pasted invite link (#261)", async () => {
    const room = () => new URLSearchParams(location.hash.slice(1)).get("room");
    const connection = () => host.querySelector(".connection")?.textContent;
    await setup();
    await type(0, "INT. SHARED - DAY");
    await click(button("Share draft", host));
    await click(button("Done", await dialog()));
    const shared = await waitFor(() => providers.find((p) => room() && p.password === room()));
    const link = room()!;

    // A link to the room the open script already joined changes nothing.
    location.hash = `room=${link}&mode=edit`;
    await sleep(100);
    expect(providers.at(-1)).toBe(shared);
    expect(shared.destroyed).toBe(false);

    // Leave the shared script, then reopen it: it opens local only.
    await click(host.querySelector<HTMLButtonElement>(".new-script-button")!);
    const created = await dialog();
    await change(created.querySelector("input")!, "Private Script");
    await click(button("Create blank script", created));
    await noDialog();
    await waitFor(() => paragraphs().length === 1 && texts()[0] === "");
    await click(button(/^Scripts/, host));
    await click(
      [
        ...host.querySelectorAll<HTMLButtonElement>(".script-list button:not(.script-list__new)"),
      ].find((script) => !script.classList.contains("is-active"))!,
    );
    await waitFor(() => texts()[0] === "INT. SHARED - DAY");
    expect(connection()).toContain("Local only");
    const before = providers.length;

    // Pasting the open script's own invite link joins its room again.
    location.hash = `room=${link}`;
    await waitFor(() => providers.length === before + 1);
    expect(providers.at(-1)?.password).toBe(link);
    await waitFor(() => texts()[0] === "INT. SHARED - DAY");
    await waitFor(() => !connection()?.includes("Local only"));
  });
});

describe("collaboration carets", () => {
  it("publishes the local caret as it moves and clears it when the editor loses focus", async () => {
    await setup();
    await click(button("Share draft", host));
    await click(button("Done", await dialog()));
    await noDialog();
    await waitFor(() => providers.length > 0);
    const local = () => providers.at(-1)!.awareness.getLocalState()!;
    await type(0, "INT. DINER - NIGHT");
    const paragraphId = paragraphs()[0].dataset.paragraphId!;

    editable().focus();
    await waitFor(() => document.activeElement === editable());
    placeCaret(paragraphs()[0], 4);
    document.dispatchEvent(new Event("selectionchange"));
    expect(local().cursor).toEqual({ paragraphId, anchor: 4, head: 4 });

    placeCaret(paragraphs()[0], 4, 9);
    document.dispatchEvent(new Event("selectionchange"));
    expect(local().cursor).toEqual({ paragraphId, anchor: 4, head: 9 });

    button("Share draft", host).focus();
    await waitFor(() => local().cursor === null);
  });
});

describe("identity", () => {
  it("renames the local device and offers sign-in when signed out", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      Response.json({
        issuer: "/write/identity",
        audience: "subscript-editor",
        token_endpoint: "/write/identity/token",
        jwks_uri: "/write/identity/jwks",
        sign_in_endpoint: "/session/new",
        authenticated: false,
      }),
    );
    await setup({ idpConfigUrl: "/write/identity/config" });
    expect(fetch).toHaveBeenCalled();
    expect(host.querySelector('[aria-label="Local device"]')).not.toBeNull();
    const name = host.querySelector<HTMLInputElement>(".identity-name-input")!;
    await change(name, "Night Writer");
    name.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    // Renaming re-signs the device identity in the background.
    await sleep(500);
    handle!.unmount();
    // The new name is kept for the next session.
    await setup({ idpConfigUrl: "/write/identity/config" });
    expect(host.querySelector<HTMLInputElement>(".identity-name-input")!.value).toBe(
      "Night Writer",
    );

    // jsdom can't follow the sign-in navigation, so check the button the signed-out state offers.
    expect(button("Sign In", host).className).toBe("identity-sign-in-cta");
    await click(button("Sign In", host));
  });

  it("publishes a renamed device to collaborators already in the room", async () => {
    history.replaceState(null, "", "/#room=writers-room");
    await setup(undefined, { joining: true });
    await waitFor(() => providers.length > 0);
    const author = () => providers.at(-1)!.awareness.getLocalState()!.author as { name: string };
    const name = host.querySelector<HTMLInputElement>(".identity-name-input")!;
    expect(author().name).toBe(name.value);
    // The name field may have only just mounted; typing before its effects run loses the edit.
    await settle();

    await change(name, "Bravo Writer");
    name.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    await waitFor(() => author().name === "Bravo Writer");
    expect(providers).toHaveLength(1);
  });

  it("shows the verified account from the identity provider", async () => {
    const keys = await crypto.subtle.generateKey(
      {
        name: "RSASSA-PKCS1-v1_5",
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: "SHA-256",
      },
      true,
      ["sign", "verify"],
    );
    const jwk = { ...(await crypto.subtle.exportKey("jwk", keys.publicKey)), kid: "test-key" };
    const base64url = (bytes: Uint8Array) =>
      btoa(String.fromCharCode(...bytes))
        .replaceAll("+", "-")
        .replaceAll("/", "_")
        .replace(/=+$/, "");
    const encode = (value: unknown) => base64url(new TextEncoder().encode(JSON.stringify(value)));
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/config"))
        return Response.json({
          issuer: `${location.origin}/write/identity`,
          audience: "subscript-editor",
          token_endpoint: "/write/identity/token",
          jwks_uri: "/write/identity/jwks",
          csrf_token: "csrf",
        });
      if (url.endsWith("/jwks")) return Response.json({ keys: [jwk] });
      const { device_jwk, nonce } = JSON.parse(String(init!.body));
      const now = Math.floor(Date.now() / 1000);
      const signingInput = `${encode({ alg: "RS256", kid: "test-key" })}.${encode({
        iss: `${location.origin}/write/identity`,
        aud: "subscript-editor",
        sub: "user-1",
        name: "Ada Writer",
        preferred_username: "ada",
        profile: "https://subscript.to/ada",
        iat: now,
        exp: now + 3600,
        nonce,
        cnf: { jwk: device_jwk },
      })}`;
      const signature = await crypto.subtle.sign(
        "RSASSA-PKCS1-v1_5",
        keys.privateKey,
        new TextEncoder().encode(signingInput),
      );
      return Response.json({
        token: `${signingInput}.${base64url(new Uint8Array(signature))}`,
      });
    });
    host = document.createElement("div");
    document.body.append(host);
    handle = mount(host, { idpConfigUrl: "/write/identity/config" });
    const profile = await waitFor(() => host.querySelector<HTMLAnchorElement>(".identity-name a"));
    expect(profile.textContent).toBe("Ada Writer");
    expect(profile.href).toBe("https://subscript.to/ada");
    expect(host.querySelector(".local-card")?.textContent).toContain("@ada");
    expect(host.querySelector('[aria-label="Verified"]')).not.toBeNull();
    expect(host.querySelector(".identity-sign-in-cta")).toBeNull();
  });
});

describe("export and feedback", () => {
  // jsdom's Blob has no text().
  const readBlob = (blob: Blob) =>
    new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(blob);
    });

  const captureDownloads = () => {
    const downloads: Array<{ name: string; blob: Blob }> = [];
    let lastBlob: Blob | null = null;
    URL.createObjectURL = (blob: Blob) => {
      lastBlob = blob;
      return "blob:download";
    };
    URL.revokeObjectURL = () => undefined;
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloads.push({ name: this.download, blob: lastBlob! });
    });
    return downloads;
  };

  it("exports Final Draft and signed archive files", async () => {
    const capture = vi.fn();
    const downloads = captureDownloads();
    await setup({ analytics: { capture, setPersonPropertiesOnce: vi.fn() } });
    await type(0, "INT. ATTIC - NIGHT");
    await sleep(500);

    await openMenu(button("Document menu", host));
    await click(menuItem("Export Final Draft"));
    await waitFor(() => downloads.length === 1);
    expect(downloads[0].name).toMatch(/\.fdx$/);
    expect(await readBlob(downloads[0].blob)).toContain("INT. ATTIC - NIGHT");

    await openMenu(button("Document menu", host));
    await click(menuItem("Export signed archive"));
    await waitFor(() => downloads.length === 2);
    expect(downloads[1].name).toMatch(/\.subscript$/);
    expect(downloads[1].blob.type).toBe("application/vnd.subscript.signed-draft+json");
    expect(JSON.parse(await readBlob(downloads[1].blob)).paragraphs[0].text).toBe(
      "INT. ATTIC - NIGHT",
    );
    expect(capture).toHaveBeenCalledWith("document exported", { format: "fdx" });
    expect(capture).toHaveBeenCalledWith("document exported", { format: "subscript" });
  });

  it("uploads the draft for feedback and reports a failed upload", async () => {
    const capture = vi.fn();
    let respond: (response: Response) => void = () => undefined;
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      if (String(input).endsWith("/write/identity/config"))
        return Response.json({
          issuer: "/write/identity",
          audience: "subscript-editor",
          token_endpoint: "/write/identity/token",
          jwks_uri: "/write/identity/jwks",
          sign_in_endpoint: "/session/new",
          csrf_token: "csrf",
          authenticated: false,
        });
      return new Promise<Response>((resolve) => (respond = resolve));
    });
    await setup({
      subscriptEnabled: true,
      idpConfigUrl: "/write/identity/config",
      analytics: { capture, setPersonPropertiesOnce: vi.fn() },
    });
    await click(button("Edit screenplay details", host));
    const details = await dialog();
    await click(button("Drama", details));
    await change(details.querySelector("textarea")!, "A logline.");
    await click(button("Save details", details));
    await noDialog();

    const feedback = button("Get Feedback", host);
    await click(feedback);
    expect(feedback.textContent).toBe("Uploading…");
    expect(feedback.disabled).toBe(true);
    const [url, init] = fetch.mock.calls.find(([url]) => url === "/write/feedback")!;
    expect(url).toBe("/write/feedback");
    expect(init!.headers).toEqual({ "X-CSRF-Token": "csrf" });
    const body = init!.body as FormData;
    expect(body.get("logline")).toBe("A logline.");
    expect(body.getAll("categories[]")).toEqual(["Drama"]);
    respond(Response.json({ error: "Please sign in to Subscript first." }, { status: 401 }));
    await waitFor(() => host.querySelector(".feedback-error"));
    // The server's reason is shown, with the sign-in page instead of a retry hint.
    expect(host.querySelector(".feedback-error")?.textContent).toBe(
      "Please sign in to Subscript first.Sign in",
    );
    expect(host.querySelector(".feedback-sign-in")?.getAttribute("href")).toContain("/session/new");

    // A successful upload is recorded before the browser is sent to the feedback page.
    await click(button("Get Feedback", host));
    expect(host.querySelector(".feedback-error")).toBeNull();
    respond(Response.json({ redirect_url: "/feedback/123" }));
    await waitFor(() => capture.mock.calls.some(([event]) => event === "feedback shared"));
    expect(capture).toHaveBeenCalledWith("feedback shared", { format: "fdx" });
  });
});
