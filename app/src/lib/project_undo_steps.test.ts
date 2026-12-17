import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { UndoSteps } from "./project_undo_steps";

const origin = Symbol("local");

const setup = () => {
  const doc = new Y.Doc();
  const list = doc.getArray<string>("list");
  const undoManager = new Y.UndoManager(list, { trackedOrigins: new Set([origin]) });
  const steps = new UndoSteps(undoManager, 500);
  const push = (value: string) => {
    doc.transact(() => list.push([value]), origin);
    steps.end();
  };
  return { list, undoManager, steps, push };
};

describe("UndoSteps", () => {
  it("ends a step after each change outside a group", () => {
    const { list, undoManager, push } = setup();
    push("a");
    push("b");
    expect(undoManager.undoStack).toHaveLength(2);
    undoManager.undo();
    expect(list.toArray()).toEqual(["a"]);
  });

  it("makes a group, nested groups included, one step apart from its neighbours", async () => {
    const { list, undoManager, steps, push } = setup();
    push("before");
    await steps.group(async () => {
      push("a");
      await new Promise((resolve) => setTimeout(resolve, 5));
      await steps.group(async () => push("b"));
      push("c");
    });
    expect(undoManager.captureTimeout).toBe(500);
    push("after");

    expect(undoManager.undoStack).toHaveLength(3);
    undoManager.undo();
    undoManager.undo();
    expect(list.toArray()).toEqual(["before"]);
  });

  it("ends the group and restores the capture window when the edit fails", async () => {
    const { undoManager, steps, push } = setup();
    await expect(
      steps.group(async () => {
        push("a");
        throw new Error("signing failed");
      }),
    ).rejects.toThrow("signing failed");
    expect(undoManager.captureTimeout).toBe(500);
    push("b");
    expect(undoManager.undoStack).toHaveLength(2);
  });
});
