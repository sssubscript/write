import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount, type WriteConfig } from "./embed";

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
const providers = vi.hoisted(() => [] as Array<{ room: string; awareness: FakeAwareness }>);
vi.mock("y-webrtc", () => ({
  WebrtcProvider: class {
    awareness: FakeAwareness;
    room: string;
    constructor(room: string, doc: { clientID: number }) {
      this.room = room;
      this.awareness = new FakeAwareness();
      this.awareness.clientID = doc.clientID;
      this.awareness.states = new Map([[doc.clientID, {}]]);
      providers.push(this);
    }
    on() {}
    destroy() {}
  },
}));

// jsdom does not implement CSS.escape, scrolling, or object URLs, which the editor uses.
globalThis.CSS ??= { escape: (value: string) => value.replace(/[^\w-]/g, "\\$&") } as typeof CSS;
Element.prototype.scrollTo ??= () => undefined;
Element.prototype.scrollIntoView ??= () => undefined;

const waitFor = async <T,>(read: () => T | null | undefined | false, timeout = 5000): Promise<T> => {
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

const setup = async (config?: Partial<WriteConfig>) => {
  host = document.createElement("div");
  document.body.append(host);
  handle = mount(host, config);
  await waitFor(() => paragraphs()[0]);
  // Wait for the identity, which loads alongside the project.
  await waitFor(() => host.querySelector(".identity-name-input, .identity-name a"));
};

const paragraphs = () => [
  ...host.querySelectorAll<HTMLElement>(".paragraph-editor[data-paragraph-id]"),
];
const texts = () => paragraphs().map((element) => element.textContent);
const types = () =>
  [...host.querySelectorAll<HTMLElement>(".paragraph[data-paragraph-id]")].map(
    (element) => [...element.classList].find((name) => name.startsWith("paragraph-"))!.slice(10),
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

const type = async (index: number, text: string) => {
  const paragraph = paragraphs()[index];
  paragraph.textContent = text;
  placeCaret(paragraph, text.length);
  editable().dispatchEvent(new Event("input", { bubbles: true }));
  await waitFor(() => texts()[index] === text);
};

const press = (target: Element, key: string, options: KeyboardEventInit = {}) =>
  target.dispatchEvent(
    new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...options }),
  );

const change = (element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) => {
  const prototype = Object.getPrototypeOf(element);
  Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(element, value);
  element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
};

const openMenu = async (trigger: HTMLElement) => {
  press(trigger, "Enter");
  return waitFor(() => document.querySelector<HTMLElement>("[role=menu]"));
};
const menuItem = (label: string) =>
  [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find(
    (element) => element.textContent?.trim() === label,
  )!;

/** Writes a two-scene screenplay through the keyboard. */
const writeTwoScenes = async () => {
  await type(0, "INT. KITCHEN - NIGHT");
  press(paragraphs()[0], "Enter");
  await waitFor(() => paragraphs().length === 2);
  await type(1, "Ann cooks.");
  press(paragraphs()[1], "Enter");
  await waitFor(() => paragraphs().length === 3);
  await type(2, "EXT. GARDEN - DAY");
  change(host.querySelectorAll<HTMLSelectElement>(".element-type-select")[2], "scene-heading");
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
  it("adds the next element on Enter and cycles element types with Tab", async () => {
    await setup();
    await type(0, "INT. KITCHEN - NIGHT");
    press(paragraphs()[0], "Enter");
    await waitFor(() => paragraphs().length === 2);
    expect(types()).toEqual(["scene-heading", "action"]);

    press(paragraphs()[1], "Tab");
    await waitFor(() => types()[1] === "character");
    expect(host.querySelector(".scene-list")?.textContent).toContain("INT. KITCHEN - NIGHT");
  });

  it("splits a line inside an element and deletes selections and characters", async () => {
    await setup();
    await type(0, "ANN COOKS");
    const first = paragraphs()[0];
    placeCaret(first, 3);
    press(first, "Enter");
    await waitFor(() => texts()[0] === "ANN\n COOKS");

    placeCaret(paragraphs()[0], 0, 4);
    press(paragraphs()[0], "Backspace");
    await waitFor(() => texts()[0] === " COOKS");

    placeCaret(paragraphs()[0], 0);
    press(paragraphs()[0], "Delete");
    await waitFor(() => texts()[0] === "COOKS");
    expect(paragraphs()).toHaveLength(1);
  });

  it("merges, removes, and steps over empty elements with Delete and Backspace", async () => {
    await setup();
    await type(0, "FADE IN:");
    press(paragraphs()[0], "Enter");
    await waitFor(() => paragraphs().length === 2);
    await type(1, "Rain.");

    // Delete at the end of an element pulls the next element up into it.
    placeCaret(paragraphs()[0], "FADE IN:".length);
    press(paragraphs()[0], "Delete");
    await waitFor(() => paragraphs().length === 1 && texts()[0] === "FADE IN:Rain.");

    // Delete at the end of the last element has nothing to merge.
    placeCaret(paragraphs()[0], "FADE IN:Rain.".length);
    press(paragraphs()[0], "Delete");
    await sleep(50);
    expect(texts()).toEqual(["FADE IN:Rain."]);

    // An empty element is removed by Delete (focusing the next) or Backspace (the previous).
    press(paragraphs()[0], "Enter");
    await waitFor(() => paragraphs().length === 2);
    press(paragraphs()[1], "Enter");
    await waitFor(() => paragraphs().length === 3);
    await type(2, "Thunder.");
    press(paragraphs()[1], "Delete");
    await waitFor(() => paragraphs().length === 2);
    expect(texts()).toEqual(["FADE IN:Rain.", "Thunder."]);

    await type(1, "");
    press(paragraphs()[1], "Backspace");
    await waitFor(() => paragraphs().length === 1);

    // Delete on the only, empty element keeps it.
    await type(0, "");
    press(paragraphs()[0], "Delete");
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
    press(first, "Delete");
    await waitFor(() => paragraphs().length === 1);
    await waitFor(() => texts()[0] === "INT. GARDEN - DAY");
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
    change(select, "transition");
    await waitFor(() => types()[0] === "transition");

    await openMenu(button(/Element$/, host));
    menuItem("Character").click();
    await waitFor(() => types()[1] === "character");

    button(/Add screenplay element/, host).click();
    await waitFor(() => types()[2] === "action");
  });

  it("undoes and redoes with the toolbar and keyboard shortcuts", async () => {
    await setup();
    await type(0, "INT. LAB - NIGHT");
    await sleep(600);
    const undo = button(/Undo/, host);
    await waitFor(() => !undo.disabled);
    undo.click();
    await waitFor(() => texts()[0] === "");
    const redo = button(/Redo/, host);
    await waitFor(() => !redo.disabled);
    redo.click();
    await waitFor(() => texts()[0] === "INT. LAB - NIGHT");

    press(document.body, "z", { ctrlKey: true });
    await waitFor(() => texts()[0] === "");
    press(document.body, "z", { ctrlKey: true, shiftKey: true });
    await waitFor(() => texts()[0] === "INT. LAB - NIGHT");
    press(document.body, "z", { metaKey: true });
    await waitFor(() => texts()[0] === "");
    press(document.body, "y", { ctrlKey: true });
    await waitFor(() => texts()[0] === "INT. LAB - NIGHT");

    // Shortcuts typed into a form field belong to that field.
    press(host.querySelector(".document-title__input")!, "z", { ctrlKey: true });
    await sleep(50);
    expect(texts()[0]).toBe("INT. LAB - NIGHT");
  });
});
