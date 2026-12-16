import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectSnapshot } from "../lib/project";
import { HistoryFeed, historyCardMessage } from "./HistoryFeed";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Checkpoint = ProjectSnapshot["checkpoints"][number];

const checkpoint = (kind: "auto" | "manual", message: string) =>
  ({ payload: { kind, message } }) as unknown as Checkpoint;

describe("historyCardMessage", () => {
  it("shows the message a version was saved with", () => {
    expect(historyCardMessage(checkpoint("manual", "  Rewrote the cold open "))).toBe(
      "Rewrote the cold open",
    );
    expect(historyCardMessage(checkpoint("auto", "Saved before viewing history"))).toBe(
      "Saved before viewing history",
    );
  });

  it("hides a message that only repeats how the version was saved", () => {
    expect(historyCardMessage(checkpoint("auto", "Saved automatically"))).toBeNull();
    expect(historyCardMessage(checkpoint("manual", "Saved version"))).toBeNull();
    expect(historyCardMessage(checkpoint("manual", "   "))).toBeNull();
    // Legacy checkpoints may predate the message field.
    expect(historyCardMessage(checkpoint("manual", undefined as unknown as string))).toBeNull();
  });
});

describe("HistoryFeed", () => {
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

  const renderFeed = (hasUnsavedChanges: boolean) =>
    act(() =>
      root.render(
        <HistoryFeed
          snapshot={{ checkpoints: [], hasUnsavedChanges, currentVersionId: null }}
          historyEntries={[]}
          previewCommitId={null}
          workingVersionLabel="Version 1"
          basedOnLabel={null}
          onPreview={vi.fn()}
        />,
      ),
    );

  it("shows the empty state when nothing has been saved or changed", () => {
    renderFeed(false);
    const empty = container.querySelector(".empty-notes");
    expect(empty?.querySelector("strong")?.textContent).toBe("No saved versions yet");
    expect(empty?.textContent).toContain(
      "Pause for 10 seconds to save automatically, or save a signed version now.",
    );
    expect(container.querySelector(".history-card")).toBeNull();
  });

  it("shows the unsaved working version instead of the empty state", () => {
    renderFeed(true);
    expect(container.querySelector(".empty-notes")).toBeNull();
    expect(container.textContent).not.toContain("No saved versions yet");
    const working = container.querySelector(".history-card--working");
    expect(working?.querySelector("strong")?.textContent).toBe("Version 1");
    expect(working?.querySelector("small")?.textContent).toBe("Initial Version");
  });
});
