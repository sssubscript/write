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

const change = async (element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) => {
  const prototype = Object.getPrototypeOf(element);
  Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(element, value);
  element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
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

/** Writes a two-scene screenplay through the keyboard. */
const writeTwoScenes = async () => {
  await type(0, "INT. KITCHEN - NIGHT");
  await press(paragraphs()[0], "Enter");
  await waitFor(() => paragraphs().length === 2);
  await type(1, "Ann cooks.");
  await press(paragraphs()[1], "Enter");
  await waitFor(() => paragraphs().length === 3);
  await type(2, "EXT. GARDEN - DAY");
  await change(host.querySelectorAll<HTMLSelectElement>(".element-type-select")[2], "scene-heading");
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
    await press(paragraphs()[0], "Enter");
    await waitFor(() => paragraphs().length === 2);
    expect(types()).toEqual(["scene-heading", "action"]);

    await press(paragraphs()[1], "Tab");
    await waitFor(() => types()[1] === "character");
    expect(host.querySelector(".scene-list")?.textContent).toContain("INT. KITCHEN - NIGHT");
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

describe("annotating", () => {
  const selectInTextarea = (index: number, start: number, end: number) => {
    const textarea = host.querySelectorAll<HTMLTextAreaElement>("textarea[data-paragraph-id]")[index];
    textarea.setSelectionRange(start, end);
    textarea.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
  };

  it("adds signed comment and replacement notes from a text selection", async () => {
    await setup();
    await type(0, "INT. KITCHEN - NIGHT");
    await click(button("Annotate", host));
    await waitFor(() => host.querySelector("textarea[data-paragraph-id]"));
    expect(host.querySelector(".writing-hint")?.textContent).toBe("Select text and add signed notes");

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

    await click((await findButton("Replace")));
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
      const [, valid, total] = /(\d+)\/(\d+)/.exec(host.querySelector(".audit-stamp strong")!.textContent!)!;
      return Number(total) >= 2 && valid === total;
    });
    expect(host.querySelector(".audit-stamp .verified")).not.toBeNull();

    // Escape dismisses the dialog without adding a note.
    await click((await findButton("Highlight")));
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
    await click((await findButton("Show notes")));
    await click((await findButton("Remove")));
    await waitFor(() => host.querySelectorAll(".note-card").length === 1);
  });

  it("annotates a selection that spans several elements", async () => {
    await setup();
    await writeTwoScenes();
    await click(button("Annotate", host));
    await click((await findButton("Strike")));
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
    expect([...host.querySelectorAll(".note-card blockquote")].map((q) => q.textContent).sort()).toEqual([
      "Ann",
      "NIGHT",
    ]);
    // The annotated element now shows the marked segment.
    await waitFor(() => host.querySelector(".annotation-selectable .annotation-strikethrough"));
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
    expect(host.querySelector("button.history-card")?.textContent).toContain("Current Saved Version");

    await type(0, "INT. OFFICE - NIGHT");
    await waitFor(() => host.querySelector(".history-card--working")?.textContent?.includes("Based on v0"));
    // Ctrl+S saves the next version from anywhere outside a dialog.
    await press(document.body, "s", { ctrlKey: true });
    await waitFor(() => host.querySelectorAll("button.history-card").length === 2);
    const cards = () => [...host.querySelectorAll<HTMLButtonElement>("button.history-card")];
    expect(cards()[1].textContent).toContain("Initial Version");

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
    await waitFor(() => host.querySelector(".script-list .is-active")?.textContent?.includes("Night Shift"));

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
    expect([...host.querySelectorAll(".document-genre")].map((genre) => genre.textContent)).toEqual([
      "Drama",
      "Western",
    ]);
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
    await waitFor(() => host.querySelector(".script-list .is-active")?.textContent?.includes("Second Script"));
    await waitFor(() => paragraphs().length === 1 && texts()[0] === "");

    const scripts = () => [...host.querySelectorAll<HTMLButtonElement>(".script-list button:not(.script-list__new)")];
    expect(scripts().find((script) => !script.classList.contains("is-active"))?.textContent).toContain("DRAFT");
    // Clicking the open script keeps it open.
    await click(scripts().find((script) => script.classList.contains("is-active"))!);
    await click(scripts().find((script) => !script.classList.contains("is-active"))!);
    await waitFor(() => texts()[0] === "INT. FIRST - DAY");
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
