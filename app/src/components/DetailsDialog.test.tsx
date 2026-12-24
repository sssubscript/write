import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LocalProject } from "../lib/project";
import { DetailsDialog, useDetailsDraft } from "./DetailsDialog";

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

type Details = { logline: string; genres: string[] };

// Stands in for LocalProject: applies the saved fields and re-renders, like a snapshot update.
const renderDetails = (initial: Details) => {
  let saved = initial;
  let open = () => {};
  const updateDetails = vi.fn((changes: Partial<Details>) => {
    saved = { ...saved, ...changes };
    render();
  });
  const project = { updateDetails } as unknown as LocalProject;
  function Harness({ details }: { details: Details }) {
    const draft = useDetailsDraft(details);
    open = draft.openDetails;
    return <DetailsDialog project={project} portalRoot={container} draft={draft} />;
  }
  const render = () => root.render(<Harness details={saved} />);
  act(render);
  act(() => open());
  // A collaborator's save arriving as a snapshot update.
  const remoteSave = (changes: Partial<Details>) =>
    act(() => {
      saved = { ...saved, ...changes };
      render();
    });
  return { updateDetails, remoteSave, saved: () => saved };
};

const logline = () => {
  const field = document.querySelector<HTMLTextAreaElement>("#screenplay-logline");
  if (!field) throw new Error("logline not rendered");
  return field;
};

const button = (name: string) => {
  const match = [...document.querySelectorAll("button")].find((item) => item.textContent === name);
  if (!match) throw new Error(`${name} button not rendered`);
  return match;
};

const typeLogline = (value: string) =>
  act(() => {
    const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
    setValue?.call(logline(), value);
    logline().dispatchEvent(new Event("input", { bubbles: true }));
  });

const click = (name: string) => act(() => button(name).click());

describe("DetailsDialog", () => {
  it("shows a collaborator's save while open and keeps it on a no-change save", () => {
    const view = renderDetails({ logline: "L1", genres: ["Drama"] });
    expect(logline().value).toBe("L1");

    view.remoteSave({ logline: "L2 by Alice", genres: ["Drama", "Horror"] });
    expect(logline().value).toBe("L2 by Alice");
    expect(button("Horror").getAttribute("aria-pressed")).toBe("true");

    click("Save details");
    expect(view.updateDetails).toHaveBeenCalledWith({});
    expect(view.saved()).toEqual({ logline: "L2 by Alice", genres: ["Drama", "Horror"] });
  });

  it("saves only the logline when only the logline was edited", () => {
    const view = renderDetails({ logline: "L1", genres: ["Drama"] });
    typeLogline("Bob's logline");
    view.remoteSave({ genres: ["Drama", "Horror"] });

    click("Save details");
    expect(view.updateDetails).toHaveBeenCalledWith({ logline: "Bob's logline" });
    expect(view.saved()).toEqual({ logline: "Bob's logline", genres: ["Drama", "Horror"] });
  });

  it("saves only the genres when only the genres were edited", () => {
    const view = renderDetails({ logline: "L1", genres: ["Drama"] });
    click("Comedy");
    view.remoteSave({ logline: "L2 by Alice" });
    expect(logline().value).toBe("L2 by Alice");

    click("Save details");
    expect(view.updateDetails).toHaveBeenCalledWith({ genres: ["Drama", "Comedy"] });
    expect(view.saved()).toEqual({ logline: "L2 by Alice", genres: ["Drama", "Comedy"] });
  });

  it("does not save a field edited back to the value it started from", () => {
    const view = renderDetails({ logline: "L1", genres: ["Drama"] });
    typeLogline("changed");
    typeLogline("L1 ");
    click("Comedy");
    click("Comedy");

    click("Save details");
    expect(view.updateDetails).toHaveBeenCalledWith({});
  });
});
