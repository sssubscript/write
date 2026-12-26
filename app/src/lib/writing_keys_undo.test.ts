import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultConfig } from "./config";
import { loadIdentity } from "./identity";
import { anchoredAnnotation, LocalProject } from "./project";
import { type WritingKeyContext, writingKeyAction } from "./writing_keys";

const opened: LocalProject[] = [];

const openProject = async () => {
  const identity = await loadIdentity(defaultConfig);
  const project = await LocalProject.open(identity, defaultConfig, {
    projectId: `delete-join-undo-${crypto.randomUUID()}`,
    initialParagraphs: [
      { id: "door", type: "action", text: "Mara opens the door." },
      { id: "rain", type: "action", text: "Rain hammers the window." },
      { id: "end", type: "action", text: "End." },
    ],
  });
  opened.push(project);
  return project;
};

// Presses Delete with the caret at the end of the first paragraph.
const deleteAtEndOfFirst = async (project: LocalProject) => {
  const { paragraphs } = project.snapshot();
  const [paragraph] = paragraphs;
  const context: WritingKeyContext = {
    key: "Delete",
    shiftKey: false,
    paragraph,
    paragraphs,
    text: paragraph.text,
    start: paragraph.text.length,
    end: paragraph.text.length,
    project,
    setCaret: vi.fn(),
    focusParagraph: vi.fn(),
    insertElement: vi.fn(async () => undefined),
  };
  await writingKeyAction(context)?.run(context);
  await project.flushPendingEdits();
};

const shown = (project: LocalProject) => project.snapshot().paragraphs.map(({ text }) => text);

const original = ["Mara opens the door.", "Rain hammers the window.", "End."];
const joined = ["Mara opens the door.Rain hammers the window.", "End."];

afterEach(() => {
  for (const project of opened.splice(0)) project.destroy();
});

describe("joining paragraphs with Delete", () => {
  it("undoes and redoes the join in one step (#404)", async () => {
    const project = await openProject();
    await project.addAnnotation({
      paragraphId: "rain",
      kind: "comment",
      start: 0,
      end: 4,
      quote: "Rain",
      body: "Heavier?",
    });
    const notes = () => project.snapshot().annotations.map((note) => note.payload.paragraphId);

    await deleteAtEndOfFirst(project);
    expect(shown(project)).toEqual(joined);
    // The note moves with its text into the joined paragraph (#403).
    expect(project.snapshot().annotations.map(anchoredAnnotation)).toMatchObject([
      { paragraphId: "door", start: 20, end: 24, quote: "Rain" },
    ]);

    expect(project.undo()).toBe(true);
    expect(shown(project)).toEqual(original);
    expect(notes()).toEqual(["rain"]);
    expect(project.snapshot().annotations[0].payload).toMatchObject({ start: 0, end: 4 });

    expect(project.redo()).toBe(true);
    expect(shown(project)).toEqual(joined);
    expect(project.snapshot().canRedo).toBe(false);
  });

  it("keeps typing after the join as a step of its own", async () => {
    const project = await openProject();

    await deleteAtEndOfFirst(project);
    const [first] = project.snapshot().paragraphs;
    project.updateParagraph(first.id, `${first.text} Still.`);
    await project.flushPendingEdits();

    expect(project.undo()).toBe(true);
    expect(shown(project)).toEqual(joined);
    expect(project.undo()).toBe(true);
    expect(shown(project)).toEqual(original);
    expect(project.snapshot().canUndo).toBe(false);
  });
});
