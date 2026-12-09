import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { type HistoryCaret, HistoryCarets } from "./project_history_caret";

const origin = Symbol("local");

const setup = () => {
  const doc = new Y.Doc();
  const texts = doc.getMap<Y.Text>("texts");
  const undoManager = new Y.UndoManager(texts, { trackedOrigins: new Set([origin]) });
  const carets = new HistoryCarets(undoManager, (id) => texts.get(id)?.length ?? null);
  let caret: HistoryCaret | null = null;
  const restored: HistoryCaret[] = [];
  carets.track({ current: () => caret, restore: (next) => restored.push(next) });
  const edit = (at: HistoryCaret | null, change: () => void) => {
    caret = at;
    doc.transact(change, origin);
    undoManager.stopCapturing();
  };
  const moveCaret = (at: HistoryCaret | null) => {
    caret = at;
  };
  return { texts, undoManager, carets, edit, moveCaret, restored };
};

describe("HistoryCarets", () => {
  it("restores the caret from before an edit on undo, and from before the undo on redo", () => {
    const { texts, undoManager, carets, edit, moveCaret, restored } = setup();
    edit(null, () => texts.set("a", new Y.Text("Mara walks in.")));
    edit({ paragraphId: "a", offset: 14 }, () => texts.get("a")?.insert(14, " Slowly."));
    moveCaret({ paragraphId: "a", offset: 22 });

    carets.step(() => undoManager.undo());
    expect(texts.get("a")?.toString()).toBe("Mara walks in.");
    expect(restored.at(-1)).toEqual({ paragraphId: "a", offset: 14 });

    moveCaret({ paragraphId: "a", offset: 14 });
    carets.step(() => undoManager.redo());
    expect(restored.at(-1)).toEqual({ paragraphId: "a", offset: 22 });

    carets.step(() => undoManager.undo());
    expect(restored.at(-1)).toEqual({ paragraphId: "a", offset: 14 });
  });

  it("moves the caret back to the paragraph a removed one was created from", () => {
    const { texts, undoManager, carets, edit, moveCaret, restored } = setup();
    edit(null, () => texts.set("a", new Y.Text("Mara walks in.")));
    edit({ paragraphId: "a", offset: 14 }, () => texts.set("b", new Y.Text("")));
    moveCaret({ paragraphId: "b", offset: 0 });

    carets.step(() => undoManager.undo());
    expect(texts.has("b")).toBe(false);
    expect(restored.at(-1)).toEqual({ paragraphId: "a", offset: 14 });

    carets.step(() => undoManager.redo());
    expect(restored.at(-1)).toEqual({ paragraphId: "b", offset: 0 });
  });

  it("clamps the offset and falls back to the current caret when the recorded one is gone", () => {
    const { texts, undoManager, carets, edit, moveCaret, restored } = setup();
    edit(null, () => {
      texts.set("a", new Y.Text("Short"));
      texts.set("b", new Y.Text("Other"));
    });
    edit({ paragraphId: "gone", offset: 3 }, () => texts.get("a")?.insert(5, "er"));
    moveCaret({ paragraphId: "b", offset: 99 });

    carets.step(() => undoManager.undo());
    expect(restored.at(-1)).toEqual({ paragraphId: "b", offset: 5 });
  });

  it("restores nothing without a caret, or once tracking stops", () => {
    const { texts, undoManager, carets, edit, restored } = setup();
    edit(null, () => texts.set("a", new Y.Text("Text")));
    carets.step(() => undoManager.undo());
    expect(restored).toEqual([]);

    edit({ paragraphId: "a", offset: 0 }, () => texts.set("a", new Y.Text("Text")));
    carets.track(null);
    carets.step(() => undoManager.undo());
    carets.step(() => undoManager.undo());
    expect(restored).toEqual([]);
  });
});
