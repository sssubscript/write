import { afterEach, describe, expect, it, vi } from "vitest";
import { mount } from "./embed";

// jsdom does not implement CSS.escape, which the editor uses to look up paragraphs by id.
globalThis.CSS ??= { escape: (value: string) => value.replace(/[^\w-]/g, "\\$&") } as typeof CSS;

const waitFor = async <T,>(read: () => T | null | undefined, timeout = 5000): Promise<T> => {
  const started = Date.now();
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() - started > timeout) throw new Error("Timed out waiting for condition");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};

const firstParagraph = (host: HTMLElement) =>
  host.querySelector<HTMLElement>(".paragraph-editor[data-paragraph-id]");

afterEach(() => {
  document.body.replaceChildren();
  document.getElementById("subscript-write-styles")?.remove();
});

describe("screenplay editing", () => {
  it("stores typed text in the shared document so it reaches collaborators", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const handle = mount(host);
    const paragraph = await waitFor(() => firstParagraph(host));
    const editable = paragraph.closest<HTMLElement>(".screenplay-editable")!;

    // Browsers dispatch input events to the contentEditable host, not the paragraph typed in.
    paragraph.textContent = "INT. KITCHEN - NIGHT";
    const range = document.createRange();
    range.setStart(paragraph.firstChild!, paragraph.textContent.length);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    editable.dispatchEvent(new Event("input", { bubbles: true }));

    // Wait past the edit commit debounce, then reopen the draft from local storage.
    await new Promise((resolve) => setTimeout(resolve, 600));
    handle.unmount();
    const reopened = document.createElement("div");
    document.body.append(reopened);
    const reopenedHandle = mount(reopened);
    const texts = () =>
      [...reopened.querySelectorAll(".paragraph-editor[data-paragraph-id]")].map(
        (element) => element.textContent,
      );
    await waitFor(() => texts().length > 0 && texts());
    expect(texts()).toContain("INT. KITCHEN - NIGHT");
    reopenedHandle.unmount();
    await new Promise((resolve) => setTimeout(resolve, 100));
  }, 15000);
});

describe("opening on a non-secure origin", () => {
  it("shows why the draft can't open instead of loading forever", async () => {
    // Browsers leave crypto.subtle undefined on plain-http origins other than localhost.
    const subtle = vi.spyOn(globalThis.crypto, "subtle", "get").mockReturnValue(undefined as never);
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const host = document.createElement("div");
    document.body.append(host);
    const handle = mount(host);
    try {
      const alert = await waitFor(() => host.querySelector(".session-error[role=alert]"));
      expect(alert.textContent).toContain("Write needs HTTPS (or localhost)");
      expect(firstParagraph(host)).toBeNull();
    } finally {
      handle.unmount();
      subtle.mockRestore();
      logged.mockRestore();
    }
  });
});

describe("FDX import", () => {
  it("opens the import as a new script and keeps the open draft", async () => {
    // jsdom does not implement scrolling, which opening a new script uses.
    Element.prototype.scrollTo ??= () => undefined;
    const host = document.createElement("div");
    document.body.append(host);
    const handle = mount(host);
    const paragraph = await waitFor(() => firstParagraph(host));
    const editable = paragraph.closest<HTMLElement>(".screenplay-editable")!;
    paragraph.textContent = "INT. HOUSE - NIGHT";
    const range = document.createRange();
    range.setStart(paragraph.firstChild!, paragraph.textContent.length);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    editable.dispatchEvent(new Event("input", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 600));
    const originalScriptCount = host.querySelectorAll(
      ".script-list button:not(.script-list__new)",
    ).length;

    const fdx = `<?xml version="1.0" encoding="UTF-8"?>
<FinalDraft DocumentType="Script" Version="3"><Content>
<Paragraph Type="Scene Heading"><Text>EXT. FIELD - DAY</Text></Paragraph>
</Content></FinalDraft>`;
    const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, "files", {
      configurable: true,
      // jsdom's File has no text(), so hand the input a minimal file-like object.
      value: [
        { name: "Imported Pilot.fdx", arrayBuffer: async () => new TextEncoder().encode(fdx) },
      ],
    });
    input.dispatchEvent(new Event("change", { bubbles: true }));

    const texts = () =>
      [...host.querySelectorAll(".paragraph-editor[data-paragraph-id]")].map(
        (element) => element.textContent,
      );
    await waitFor(() => texts().includes("EXT. FIELD - DAY"));
    expect(texts()).not.toContain("INT. HOUSE - NIGHT");
    const scriptButtons = () => [
      ...host.querySelectorAll<HTMLButtonElement>(".script-list button:not(.script-list__new)"),
    ];
    await waitFor(() => scriptButtons().length > originalScriptCount);
    expect(host.querySelector(".script-list .is-active")?.textContent).toContain("Imported Pilot");

    // The draft that was open before the import is still there, unchanged.
    scriptButtons()
      .find((button) => !button.classList.contains("is-active"))!
      .click();
    await waitFor(() => texts().includes("INT. HOUSE - NIGHT"));
    handle.unmount();
    await new Promise((resolve) => setTimeout(resolve, 100));
  }, 15000);
});

describe("analytics bridge", () => {
  it("emits content-free lifecycle events to a host-injected bridge", async () => {
    // jsdom does not implement scrolling, which creating a script uses.
    Element.prototype.scrollTo ??= () => undefined;
    const capture = vi.fn();
    const setPersonPropertiesOnce = vi.fn();
    const host = document.createElement("div");
    document.body.append(host);
    const handle = mount(host, { analytics: { capture, setPersonPropertiesOnce } });
    await waitFor(() => firstParagraph(host));
    await waitFor(() => capture.mock.calls.length > 0);
    expect(capture).toHaveBeenCalledWith("document opened", { shared: false });
    expect(setPersonPropertiesOnce).toHaveBeenCalledWith(
      expect.objectContaining({ landing_page: expect.any(String) }),
    );

    host.querySelector<HTMLButtonElement>(".new-script-button")!.click();
    const titleInput = await waitFor(() =>
      document.querySelector<HTMLInputElement>("#new-script-title"),
    );
    titleInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await waitFor(() => capture.mock.calls.some(([event]) => event === "document created"));
    await waitFor(
      () => capture.mock.calls.filter(([event]) => event === "document opened").length > 1,
    );

    for (const [, properties] of capture.mock.calls) {
      expect(JSON.stringify(properties)).not.toMatch(/screenplay|untitled/i);
    }
    handle.unmount();
    await new Promise((resolve) => setTimeout(resolve, 100));
  }, 15000);

  it("counts an imported Final Draft script as created, then opened", async () => {
    Element.prototype.scrollTo ??= () => undefined;
    const capture = vi.fn();
    const host = document.createElement("div");
    document.body.append(host);
    const handle = mount(host, { analytics: { capture, setPersonPropertiesOnce: vi.fn() } });
    await waitFor(() => firstParagraph(host));
    await waitFor(() => capture.mock.calls.length > 0);
    // The draft opened automatically on a first visit is not one the writer created.
    expect(capture.mock.calls.map(([event]) => event)).not.toContain("document created");

    const fdx = `<FinalDraft DocumentType="Script" Version="3"><Content>
<Paragraph Type="Scene Heading"><Text>EXT. FIELD - DAY</Text></Paragraph>
</Content></FinalDraft>`;
    const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, "files", {
      configurable: true,
      value: [
        { name: "Imported Pilot.fdx", arrayBuffer: async () => new TextEncoder().encode(fdx) },
      ],
    });
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await waitFor(
      () => capture.mock.calls.filter(([event]) => event === "document opened").length > 1,
    );

    expect(capture.mock.calls.slice(1)).toEqual([
      ["document created", {}],
      ["document opened", { shared: false }],
    ]);
    handle.unmount();
    await new Promise((resolve) => setTimeout(resolve, 100));
  }, 15000);
});

describe("Final Draft import", () => {
  const importFdx = async (host: HTMLElement, contents: string) => {
    const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, "files", {
      configurable: true,
      // Return the bytes directly rather than rely on jsdom's File, which the import reads.
      value: [
        Object.assign(new File([contents], "bad.fdx"), {
          arrayBuffer: async () => new TextEncoder().encode(contents),
        }),
      ],
    });
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return waitFor(() => host.querySelector<HTMLElement>(".import-error"));
  };

  it.each([
    ["not xml", "This file is not a valid Final Draft document."],
    [
      "<FinalDraft><Content/></FinalDraft>",
      "The Final Draft file contains no screenplay paragraphs.",
    ],
  ])("shows an error instead of failing silently for %s", async (contents, message) => {
    const host = document.createElement("div");
    document.body.append(host);
    const handle = mount(host);
    await waitFor(() => firstParagraph(host));

    const error = await importFdx(host, contents);
    expect(error.getAttribute("role")).toBe("alert");
    expect(error.textContent).toBe(message);
    handle.unmount();
  });
});

describe("annotate tool shortcuts", () => {
  const pressed = (host: HTMLElement) =>
    host.querySelector(".toolstrip button[aria-pressed=true] .tool-icon")?.parentElement
      ?.textContent;
  const press = (target: EventTarget, key: string, init: KeyboardEventInit = {}) =>
    target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, ...init }));

  it("selects the tool named in each tooltip with H, S, R, and C", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const handle = mount(host);
    await waitFor(() => firstParagraph(host));
    const tab = (label: string) =>
      [...host.querySelectorAll<HTMLButtonElement>("[role=tab]")].find(
        (button) => button.textContent === label,
      )!;

    // The shortcuts do nothing outside Annotate mode.
    press(document.body, "h");
    tab("Annotate").click();
    await waitFor(() => pressed(host));
    expect(pressed(host)).toBe("Comment");

    for (const [key, label] of [
      ["h", "Highlight"],
      ["S", "Strike"],
      ["r", "Replace"],
      ["c", "Comment"],
    ]) {
      press(document.body, key);
      await waitFor(() => pressed(host) === label);
    }

    // Modified keys and typing into a field leave the tool alone.
    press(document.body, "h", { metaKey: true });
    const input = document.createElement("input");
    host.append(input);
    press(input, "h");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(pressed(host)).toBe("Comment");

    // Switching back to Write removes the handler.
    tab("Write").click();
    await waitFor(() => !pressed(host));
    press(document.body, "h");
    tab("Annotate").click();
    await waitFor(() => pressed(host));
    expect(pressed(host)).toBe("Comment");

    handle.unmount();
    await new Promise((resolve) => setTimeout(resolve, 100));
  }, 15000);
});
