import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CollaboratorRestoreNotice } from "./CollaboratorRestoreNotice";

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

const renderNotice = (version: string | null, onDismiss = vi.fn()) => {
  act(() => root.render(<CollaboratorRestoreNotice version={version} onDismiss={onDismiss} />));
  return onDismiss;
};

describe("CollaboratorRestoreNotice", () => {
  it("renders nothing without a restored version", () => {
    renderNotice(null);
    expect(container.innerHTML).toBe("");
  });

  it("names the restored version in a status message", () => {
    renderNotice("Draft 3");
    const status = container.querySelector('[role="status"]');
    expect(status?.querySelector("strong")?.textContent).toBe("Draft 3");
    expect(status?.textContent).toContain("A collaborator restored the script to Draft 3.");
    expect(status?.textContent).toContain("Edits made after that version were replaced.");
  });

  it("calls onDismiss once when Dismiss is clicked", () => {
    const onDismiss = renderNotice("Draft 3");
    const button = [...container.querySelectorAll("button")].find(
      (candidate) => candidate.textContent === "Dismiss",
    );
    act(() => button?.click());
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
