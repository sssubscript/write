import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LocalProject } from "../lib/project";
import { CheckpointDialog } from "./CheckpointDialog";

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
});

const renderDialog = (checkpoint: (message: string) => Promise<void>) => {
  const onOpenChange = vi.fn();
  const project = { checkpoint: vi.fn(checkpoint) };
  act(() =>
    root.render(
      <CheckpointDialog
        open
        onOpenChange={onOpenChange}
        portalRoot={container}
        project={project as unknown as LocalProject}
      />,
    ),
  );
  const input = container.querySelector<HTMLInputElement>('input[placeholder="What changed?"]');
  if (!input) throw new Error("message field not rendered");
  return { input, project, onOpenChange };
};

const type = (input: HTMLInputElement, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });

const press = (input: HTMLInputElement, init: KeyboardEventInit) =>
  act(() => {
    input.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
  });

describe("CheckpointDialog", () => {
  it("saves the version with its message and closes when Enter is pressed in the field", async () => {
    const { input, project, onOpenChange } = renderDialog(async () => {});
    type(input, "Opening scene");
    press(input, { key: "Enter" });
    expect(project.checkpoint).toHaveBeenCalledExactlyOnceWith("Opening scene");
    await act(async () => {});
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(input.value).toBe("");
  });

  it("ignores Enter while an IME is composing and other keys", () => {
    const { input, project } = renderDialog(async () => {});
    press(input, { key: "Enter", isComposing: true });
    press(input, { key: "a" });
    expect(project.checkpoint).not.toHaveBeenCalled();
  });

  it("starts no second save while the first is still in flight", async () => {
    let finish = () => {};
    const { input, project, onOpenChange } = renderDialog(
      () => new Promise<void>((resolve) => (finish = resolve)),
    );
    press(input, { key: "Enter" });
    press(input, { key: "Enter" });
    const saveButton = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Save version",
    );
    act(() => saveButton?.click());
    expect(project.checkpoint).toHaveBeenCalledTimes(1);

    await act(async () => finish());
    expect(onOpenChange).toHaveBeenCalledWith(false);
    // Once the save has finished, a new save can start.
    press(input, { key: "Enter" });
    expect(project.checkpoint).toHaveBeenCalledTimes(2);
  });
});
