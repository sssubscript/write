import { describe, expect, it } from "vitest";
import type { ProjectSnapshot } from "../lib/project";
import { historyCardMessage } from "./HistoryFeed";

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
