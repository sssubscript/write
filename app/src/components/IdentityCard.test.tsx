import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultConfig } from "../lib/config";
import type { DeviceIdentity } from "../lib/identity";
import { IdentityCard } from "./IdentityCard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Stands in for the stored rename: trims like renameIdentity and keeps the old name when blank.
const renameIdentity = vi.hoisted(() =>
  vi.fn(async (identity: { name: string }, name: string) => ({
    ...identity,
    name: name.trim() || identity.name,
  })),
);
vi.mock("../lib/identity", () => ({ renameIdentity }));

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  renameIdentity.mockClear();
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

// Re-renders with each renamed identity, like useProjectSession once the rename is saved.
const renderCard = (name: string) => {
  let identity = { id: "device-1", name, idp: { status: "signed-out" } } as DeviceIdentity;
  const onRenameIdentity = vi.fn((pending: Promise<DeviceIdentity>) => {
    void pending.then((next) => {
      identity = next;
      render();
    });
  });
  const render = () =>
    root.render(
      <IdentityCard
        identity={identity}
        onRenameIdentity={onRenameIdentity}
        config={defaultConfig}
      />,
    );
  act(render);
  const input = container.querySelector<HTMLInputElement>(
    'input[aria-label="Local device username"]',
  );
  if (!input) throw new Error("username input not rendered");
  return { input, onRenameIdentity, identity: () => identity };
};

const type = (input: HTMLInputElement, value: string) =>
  act(() => {
    input.focus();
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setValue?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });

const press = (input: HTMLInputElement, key: string, init: KeyboardEventInit = {}) =>
  act(async () => {
    input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, ...init }));
  });

describe("IdentityCard provider message", () => {
  const renderWith = (idp: DeviceIdentity["idp"]) => {
    const identity = { id: "device-1", name: "Device", idp } as DeviceIdentity;
    act(() =>
      root.render(
        <IdentityCard identity={identity} onRenameIdentity={vi.fn()} config={defaultConfig} />,
      ),
    );
    return container.querySelector('[role="status"]');
  };

  it("shows why the account could not be verified, until it is", () => {
    expect(renderWith({ status: "error", message: "Reload the page." })?.textContent).toBe(
      "Reload the page.",
    );
    expect(renderWith({ status: "signed-out" })).toBeNull();
  });
});

describe("IdentityCard username input", () => {
  it("saves the typed name and leaves the field on Enter", async () => {
    const { input, identity } = renderCard("Old Name");
    type(input, "  New Name  ");
    await press(input, "Enter");

    expect(renameIdentity).toHaveBeenCalledWith(expect.anything(), "New Name", defaultConfig);
    expect(identity().name).toBe("New Name");
    expect(input.value).toBe("New Name");
    expect(document.activeElement).not.toBe(input);
  });

  it("restores the saved name on Escape without renaming", async () => {
    const { input, onRenameIdentity } = renderCard("Old Name");
    type(input, "Typed then escaped");
    await press(input, "Escape");

    expect(onRenameIdentity).not.toHaveBeenCalled();
    expect(input.value).toBe("Old Name");
    expect(document.activeElement).not.toBe(input);
  });

  it("shows the name in use after a blank or whitespace-only rename", async () => {
    const { input, onRenameIdentity } = renderCard("Old Name");
    for (const blank of ["", "   "]) {
      type(input, blank);
      await act(async () => input.blur());
      expect(input.value).toBe("Old Name");
    }
    expect(onRenameIdentity).not.toHaveBeenCalled();
  });

  it("hands the rename over before Ctrl/Cmd+S reaches the editor's save shortcut", async () => {
    const { input, onRenameIdentity } = renderCard("Old Name");
    const renamesWhenSaving: number[] = [];
    const onSave = () => renamesWhenSaving.push(onRenameIdentity.mock.calls.length);
    window.addEventListener("keydown", onSave);
    try {
      type(input, "Typed Name");
      await press(input, "s", { ctrlKey: true });
      type(input, "Second Name");
      await press(input, "s", { metaKey: true });
    } finally {
      window.removeEventListener("keydown", onSave);
    }

    expect(renamesWhenSaving).toEqual([1, 2]);
    expect(input.value).toBe("Second Name");
  });
});

describe("IdentityCard account name", () => {
  const renderAccount = (profileUrl?: string) => {
    const identity = {
      id: "device-1",
      name: "Mara Okafor",
      identity: { assurance: "authoritative", fullName: "Mara Okafor", profileUrl },
      idp: { status: "authenticated" },
    } as unknown as DeviceIdentity;
    act(() =>
      root.render(
        <IdentityCard identity={identity} onRenameIdentity={vi.fn()} config={defaultConfig} />,
      ),
    );
  };

  it("is read-only text without a profile URL", () => {
    renderAccount();
    expect(container.querySelector(".identity-name strong")?.textContent).toBe("Mara Okafor");
    expect(container.querySelector("input, a")).toBeNull();
    expect(container.querySelector('[aria-label="Verified"]')).not.toBeNull();
  });

  it("links to the profile URL when there is one", () => {
    renderAccount("https://idp.test/people/mara");
    const link = container.querySelector(".identity-name a");
    expect(link?.textContent).toBe("Mara Okafor");
    expect(link?.getAttribute("href")).toBe("https://idp.test/people/mara");
    expect(container.querySelector("input")).toBeNull();
  });
});
