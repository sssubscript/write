import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LocalProject, ProjectSnapshot } from "../lib/project";
import { useHistoryView } from "./useHistoryView";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type HistoryView = ReturnType<typeof useHistoryView>;

const checkpoint = (id: string, createdAt: string, version?: string) =>
  ({
    payload: {
      id,
      parent: null,
      version,
      kind: "manual",
      message: id,
      stateHash: id,
      operationCount: 0,
      state: {
        paragraphs: [{ id: `${id}-p`, type: "action", text: `${id} text` }],
        annotations: [],
      },
      createdAt,
    },
  }) as unknown as ProjectSnapshot["checkpoints"][number];

const snapshotWith = (
  checkpoints: ProjectSnapshot["checkpoints"],
  currentVersionId: string | null,
  hasUnsavedChanges = false,
) =>
  ({
    paragraphs: [{ id: "live", type: "action", text: "live text" }],
    annotations: [],
    checkpoints,
    currentVersionId,
    hasUnsavedChanges,
  }) as unknown as ProjectSnapshot;

const oldest = checkpoint("a", "2026-01-01T00:00:00.000Z", "v0");
const middle = checkpoint("b", "2026-01-02T00:00:00.000Z", "v1");
const newest = checkpoint("c", "2026-01-03T00:00:00.000Z", "v2");

describe("useHistoryView", () => {
  let container: HTMLDivElement;
  let root: Root;
  let view: HistoryView;

  function Probe(props: {
    snapshot: ProjectSnapshot;
    project?: LocalProject | null;
    previewCommitId?: string | null;
    setPreviewCommitId?: (commitId: string | null) => void;
  }) {
    view = useHistoryView(
      props.snapshot,
      props.project ?? null,
      props.previewCommitId ?? null,
      props.setPreviewCommitId ?? (() => {}),
    );
    return null;
  }

  const render = (props: Parameters<typeof Probe>[0]) => {
    act(() => root.render(<Probe {...props} />));
    return view;
  };

  const ids = (entries: HistoryView["historyEntries"]) => entries.map((entry) => entry.payload.id);

  beforeEach(() => {
    container = document.createElement("div");
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
  });

  it("lists the current version first and the rest newest first", () => {
    const history = render({ snapshot: snapshotWith([oldest, middle, newest], "b") });
    expect(ids(history.historyEntries)).toEqual(["b", "c", "a"]);
  });

  it("orders every version newest first when none is current", () => {
    const history = render({ snapshot: snapshotWith([middle, oldest, newest], null) });
    expect(ids(history.historyEntries)).toEqual(["c", "b", "a"]);
  });

  it("does not reorder the snapshot's own checkpoints", () => {
    const checkpoints = [oldest, middle, newest];
    render({ snapshot: snapshotWith(checkpoints, "a") });
    expect(ids(checkpoints)).toEqual(["a", "b", "c"]);
  });

  it("shows the live document unless a saved version is previewed", () => {
    const snapshot = snapshotWith([oldest, middle], "b");
    const live = render({ snapshot });
    expect(live.isHistoryPreview).toBe(false);
    expect(live.viewedParagraphs[0]?.text).toBe("live text");

    const preview = render({ snapshot, previewCommitId: "a" });
    expect(preview.isHistoryPreview).toBe(true);
    expect(preview.previewCommit?.payload.id).toBe("a");
    expect(preview.viewedParagraphs[0]?.text).toBe("a text");
  });

  it("labels the working copy after the current version", () => {
    expect(render({ snapshot: snapshotWith([oldest, middle], "b") })).toMatchObject({
      currentVersionLabel: "v1",
      workingVersionLabel: "v1",
    });
    expect(render({ snapshot: snapshotWith([oldest, middle], "b", true) })).toMatchObject({
      currentVersionLabel: "v1",
      workingVersionLabel: "v2",
    });
    expect(render({ snapshot: snapshotWith([], null) })).toMatchObject({
      currentVersion: null,
      currentVersionLabel: "v0",
      workingVersionLabel: "v0",
    });
  });

  it("saves the working copy before previewing, and clears the preview for the current version", async () => {
    const saveWorkingCopy = vi.fn(async () => {});
    const project = {
      saveWorkingCopy,
      snapshot: () => ({ currentVersionId: "b" }),
    } as unknown as LocalProject;
    const setPreviewCommitId = vi.fn();
    const history = render({
      snapshot: snapshotWith([oldest, middle], "b"),
      project,
      setPreviewCommitId,
    });

    await history.previewHistoryEntry("a");
    await history.previewHistoryEntry("b");

    expect(saveWorkingCopy).toHaveBeenCalledWith("Saved before viewing history");
    expect(setPreviewCommitId.mock.calls).toEqual([["a"], [null]]);
  });

  it("does nothing when no project is open", async () => {
    const setPreviewCommitId = vi.fn();
    const history = render({ snapshot: snapshotWith([oldest], "a"), setPreviewCommitId });
    await history.previewHistoryEntry("a");
    expect(setPreviewCommitId).not.toHaveBeenCalled();
  });
});
