import * as Tooltip from "@radix-ui/react-tooltip";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LocalProject } from "../lib/project";
import { DocumentTitle } from "./DocumentTitle";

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

// Stands in for LocalProject: saves the normalised title and re-renders with it, like a snapshot update.
const renderTitle = (initial: string) => {
  let saved = initial;
  const updateTitle = vi.fn((title: string) => {
    saved = title.trim() || "Untitled screenplay";
    render();
    return saved;
  });
  const project = { updateTitle } as unknown as LocalProject;
  const render = () =>
    root.render(
      <Tooltip.Provider>
        <DocumentTitle
          project={project}
          snapshot={{ title: saved, genres: [], logline: "" }}
          portalRoot={null}
          onOpenDetails={() => {}}
        />
      </Tooltip.Provider>,
    );
  act(render);
  const input = container.querySelector<HTMLInputElement>('input[aria-label="Screenplay title"]');
  if (!input) throw new Error("title input not rendered");
  // A collaborator's rename arriving as a snapshot update.
  const rename = (title: string) =>
    act(() => {
      saved = title;
      render();
    });
  return { input, updateTitle, rename, saved: () => saved };
};

const type = (input: HTMLInputElement, value: string) =>
  act(() => {
    input.focus();
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setValue?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });

const press = (input: HTMLInputElement, key: string) =>
  act(() => {
    input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  });

describe("DocumentTitle title input", () => {
  it("discards the typed title on Escape (#106)", () => {
    const { input, updateTitle, saved } = renderTitle("Untitled screenplay");
    type(input, "Typed then escaped");
    press(input, "Escape");

    expect(updateTitle).not.toHaveBeenCalled();
    expect(saved()).toBe("Untitled screenplay");
    expect(input.value).toBe("Untitled screenplay");
    expect(document.activeElement).not.toBe(input);
  });

  it("saves the typed title on Enter", () => {
    const { input, updateTitle } = renderTitle("Untitled screenplay");
    type(input, "Night Shift");
    press(input, "Enter");

    expect(updateTitle).toHaveBeenCalledWith("Night Shift");
    expect(input.value).toBe("Night Shift");
  });

  it("saves on blur after an earlier Escape", () => {
    const { input, updateTitle } = renderTitle("Draft");
    type(input, "Dropped");
    press(input, "Escape");
    type(input, "Kept");
    act(() => input.blur());

    expect(updateTitle).toHaveBeenCalledTimes(1);
    expect(updateTitle).toHaveBeenCalledWith("Kept");
    expect(input.value).toBe("Kept");
  });

  it("shows the default title when a blank title normalises to the saved one (#106)", () => {
    const { input } = renderTitle("Untitled screenplay");
    type(input, "   ");
    press(input, "Enter");

    expect(input.value).toBe("Untitled screenplay");
  });

  it("drops trailing spaces the save trimmed off (#106)", () => {
    const { input, saved } = renderTitle("Padded");
    type(input, "Padded   ");
    act(() => input.blur());

    expect(saved()).toBe("Padded");
    expect(input.value).toBe("Padded");
  });

  it("keeps the title being typed when a collaborator renames the script (#373)", () => {
    const { input, updateTitle, rename, saved } = renderTitle("Draft");
    type(input, "Bob is typing a long ti");
    rename("Alice title");

    expect(input.value).toBe("Bob is typing a long ti");
    type(input, "Bob is typing a long title");
    press(input, "Enter");

    expect(updateTitle).toHaveBeenCalledWith("Bob is typing a long title");
    expect(saved()).toBe("Bob is typing a long title");
    expect(input.value).toBe("Bob is typing a long title");
  });

  it("shows the collaborator's title after Escape cancels an edit they renamed under (#373)", () => {
    const { input, updateTitle, rename } = renderTitle("Draft");
    type(input, "Abandoned");
    rename("Alice title");
    press(input, "Escape");

    expect(updateTitle).not.toHaveBeenCalled();
    expect(input.value).toBe("Alice title");
  });

  it("follows a rename while focused without typing, and blur does not re-save the old title (#373)", () => {
    const { input, updateTitle, rename, saved } = renderTitle("Draft");
    act(() => input.focus());
    rename("Alice title");

    expect(input.value).toBe("Alice title");
    act(() => input.blur());
    expect(updateTitle).not.toHaveBeenCalled();
    expect(saved()).toBe("Alice title");
  });

  it("saves a title still being typed when the page is unloaded (#374)", () => {
    const { input, updateTitle, saved } = renderTitle("Draft");
    type(input, "Unloaded");
    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });

    expect(updateTitle).toHaveBeenCalledWith("Unloaded");
    expect(saved()).toBe("Unloaded");
    expect(document.activeElement).toBe(input);
  });

  it("saves a title still being typed when the page is hidden (#374)", () => {
    const { input, updateTitle, saved } = renderTitle("Draft");
    type(input, "Hidden");
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    try {
      act(() => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
    } finally {
      visibility.mockRestore();
    }

    expect(updateTitle).toHaveBeenCalledWith("Hidden");
    expect(saved()).toBe("Hidden");
  });

  it("does not save on unload when the title is unchanged or was cancelled (#374)", () => {
    const { input, updateTitle } = renderTitle("Draft");
    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });
    type(input, "Dropped");
    press(input, "Escape");
    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });

    expect(updateTitle).not.toHaveBeenCalled();
  });

  it("does not save on unload over a collaborator's rename when nothing was typed (#374)", () => {
    const { input, updateTitle, rename } = renderTitle("Draft");
    act(() => input.focus());
    rename("Alice title");
    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });

    expect(updateTitle).not.toHaveBeenCalled();
  });
});
