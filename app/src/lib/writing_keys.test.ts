import { describe, expect, it, vi } from "vitest";
import type { ScreenplayParagraph } from "./fdx";
import { type WritingKeyContext, writingKeyAction } from "./writing_keys";

const paragraphs: ScreenplayParagraph[] = [
  { id: "scene", type: "scene-heading", text: "INT. OFFICE - DAY" },
  { id: "action", type: "action", text: "Phones ring." },
];

// A commit whose signature waits on a token refresh that has not answered yet (#229).
const contextWithPendingCommit = (
  overrides: Partial<WritingKeyContext>,
): WritingKeyContext & { project: Record<string, ReturnType<typeof vi.fn>> } => {
  const project = {
    updateParagraph: vi.fn(),
    deleteParagraph: vi.fn(async () => null),
    joinParagraph: vi.fn(async () => null),
    commitParagraph: vi.fn(() => new Promise<void>(() => undefined)),
    changeParagraphType: vi.fn(async () => undefined),
    insertParagraphBefore: vi.fn(async () => "inserted"),
    asOneUndoStep: vi.fn((edit: () => Promise<unknown>) => edit()),
    asOneUpdate: vi.fn((edit: () => unknown) => edit()),
  };
  return {
    key: "Enter",
    shiftKey: false,
    paragraph: paragraphs[0],
    paragraphs,
    text: paragraphs[0].text,
    start: paragraphs[0].text.length,
    end: paragraphs[0].text.length,
    project,
    setCaret: vi.fn(),
    focusParagraph: vi.fn(),
    insertElement: vi.fn(async () => undefined),
    ...overrides,
  };
};

const press = async (context: WritingKeyContext) => {
  void writingKeyAction(context)?.run(context);
  // Let every step that does not wait on the commit run.
  await new Promise((resolve) => setTimeout(resolve, 0));
};

describe("writing keys while a commit is being signed", () => {
  it("Enter at the end starts the next element without waiting for the commit", async () => {
    const context = contextWithPendingCommit({});
    await press(context);
    expect(context.project.commitParagraph).toHaveBeenCalledWith("scene");
    expect(context.insertElement).toHaveBeenCalledWith("scene", "action");
  });

  it("Enter at the start pushes the paragraph down without waiting for the commit", async () => {
    const context = contextWithPendingCommit({ paragraph: paragraphs[1], start: 0, end: 0 });
    context.text = paragraphs[1].text;
    await press(context);
    expect(context.setCaret).toHaveBeenCalledWith(0);
    expect(context.project.insertParagraphBefore).toHaveBeenCalledWith("action", "action");
  });

  it("Tab changes the type and keeps the caret without waiting for the commit", async () => {
    const context = contextWithPendingCommit({ key: "Tab", start: 3, end: 5 });
    await press(context);
    expect(context.project.changeParagraphType).toHaveBeenCalledWith("scene", "action");
    expect(context.focusParagraph).toHaveBeenCalledWith("scene", { start: 3, end: 5 });
  });
});

describe("joining paragraphs with Delete", () => {
  it("joins the following paragraph so its notes move with its text (#403)", async () => {
    const context = contextWithPendingCommit({ key: "Delete" });
    await press(context);
    expect(context.setCaret).toHaveBeenCalledWith(17);
    expect(context.project.joinParagraph).toHaveBeenCalledWith(
      "scene",
      "INT. OFFICE - DAYPhones ring.",
      { paragraphId: "action", keptFrom: 0, offset: 17 },
    );
    expect(context.project.deleteParagraph).not.toHaveBeenCalled();
  });
});
