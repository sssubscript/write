import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startSignIn } from "../lib/sign_in_return";
import {
  DocumentMenu,
  ImportButton,
  PresenceSummary,
  TransferStatus,
  useFdxPicker,
} from "./TopbarActions";

vi.mock("../lib/sign_in_return", () => ({ startSignIn: vi.fn() }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.mocked(startSignIn).mockClear();
});

function ImportHarness({ onImport }: { onImport: (file: File) => void }) {
  const picker = useFdxPicker(onImport);
  return (
    <>
      <ImportButton onClick={picker.open} />
      {picker.input}
    </>
  );
}

describe("ImportButton", () => {
  const renderImport = () => {
    const onImport = vi.fn();
    act(() => root.render(<ImportHarness onImport={onImport} />));
    const button = [...container.querySelectorAll("button")].find(
      (candidate) => candidate.textContent === "Import FDX",
    );
    const input = container.querySelector<HTMLInputElement>('input[type="file"]');
    if (!button || !input) throw new Error("import controls not rendered");
    return { button, input, onImport };
  };

  // jsdom can't fill a file input, so stand in for the browser's file list and value.
  const choose = (input: HTMLInputElement, files: File[]) => {
    let value = files.length ? `C:\\fakepath\\${files[0].name}` : "";
    Object.defineProperty(input, "files", { configurable: true, value: files });
    Object.defineProperty(input, "value", {
      configurable: true,
      get: () => value,
      set: (next: string) => {
        value = next;
      },
    });
    act(() => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
  };

  it("opens the hidden file picker when Import FDX is clicked", () => {
    const { button, input } = renderImport();
    expect(input.hidden).toBe(true);
    const click = vi.spyOn(input, "click").mockImplementation(() => {});

    act(() => button.click());

    expect(click).toHaveBeenCalledTimes(1);
  });

  it("imports the chosen file and clears the input so the same file can be chosen again", () => {
    const { input, onImport } = renderImport();
    const file = new File(["<FinalDraft />"], "pilot.fdx", { type: "application/xml" });

    choose(input, [file]);

    expect(onImport).toHaveBeenCalledExactlyOnceWith(file);
    expect(input.value).toBe("");
  });

  it("does nothing when the picker closes without a file", () => {
    const { input, onImport } = renderImport();

    choose(input, []);

    expect(onImport).not.toHaveBeenCalled();
    expect(input.value).toBe("");
  });
});

describe("PresenceSummary avatars", () => {
  it("shows the first whole character of each collaborator's name", () => {
    const names = ["😀 Zed", "e\u0301lise", "ada"];
    act(() =>
      root.render(
        <PresenceSummary
          snapshot={{
            peers: names.length,
            connected: true,
            relay: "connected",
            presences: names.map((name, index) => ({
              clientId: index + 1,
              author: { id: `writer-${index}`, name, color: "red" },
            })),
          }}
        />,
      ),
    );
    const avatars = [...container.querySelectorAll(".presence-stack i")];
    expect(avatars.map((avatar) => avatar.textContent)).toEqual(["😀", "E\u0301", "A"]);
    expect(avatars.map((avatar) => avatar.getAttribute("title"))).toEqual(names);
  });
});

describe("TransferStatus sign-in link", () => {
  const signInUrl = "https://subscript.example/sign_in?return_to=%2Fwrite";

  const renderLink = () => {
    act(() =>
      root.render(
        <TransferStatus
          subscriptEnabled
          feedbackStatus="error"
          feedbackError={{ message: "Sign in to Subscript first.", signInUrl }}
          importError={null}
          onGetFeedback={() => {}}
        />,
      ),
    );
    const link = container.querySelector<HTMLAnchorElement>("a.feedback-sign-in");
    if (!link) throw new Error("sign-in link not rendered");
    return link;
  };

  // Records whether the component prevented the click, then stops jsdom from trying to navigate.
  const clickLink = (link: HTMLAnchorElement, init: MouseEventInit = {}) => {
    let prevented: boolean | undefined;
    const record = (event: Event) => {
      prevented = event.defaultPrevented;
      event.preventDefault();
    };
    document.addEventListener("click", record);
    try {
      act(() => {
        link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...init }));
      });
    } finally {
      document.removeEventListener("click", record);
    }
    return prevented;
  };

  it("shows the error with a link to the sign-in URL", () => {
    const link = renderLink();
    expect(link.textContent).toBe("Sign in");
    expect(link.getAttribute("href")).toBe(signInUrl);
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      "Sign in to Subscript first.Sign in",
    );
  });

  it("starts sign-in in this tab on a plain click", () => {
    const link = renderLink();

    expect(clickLink(link)).toBe(true);
    expect(startSignIn).toHaveBeenCalledExactlyOnceWith(signInUrl);
  });

  it.each([
    ["meta", { metaKey: true }],
    ["ctrl", { ctrlKey: true }],
    ["shift", { shiftKey: true }],
    ["alt", { altKey: true }],
  ] as const)("leaves a %s-click to the browser so it opens elsewhere", (_key, modifier) => {
    const link = renderLink();

    expect(clickLink(link, modifier)).toBe(false);
    expect(startSignIn).not.toHaveBeenCalled();
  });
});
