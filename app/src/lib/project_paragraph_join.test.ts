import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { defaultConfig } from "./config";
import type { ScreenplayParagraph } from "./fdx";
import { type DeviceIdentity, loadIdentity, verify } from "./identity";
import { type Annotation, anchoredAnnotation, LocalProject } from "./project";

let identity: DeviceIdentity;
const opened: LocalProject[] = [];

beforeAll(async () => {
  identity = await loadIdentity(defaultConfig);
});

afterEach(() => {
  for (const project of opened.splice(0)) project.destroy();
});

const script: ScreenplayParagraph[] = [
  { id: "p1", type: "action", text: "Mara opens the door." },
  { id: "p2", type: "action", text: "Rain hammers the window." },
  { id: "p3", type: "action", text: "End." },
];

const openProject = async () => {
  const project = await LocalProject.open(identity, defaultConfig, {
    projectId: `join-${crypto.randomUUID()}`,
    initialTitle: "Pilot",
    initialParagraphs: script,
  });
  opened.push(project);
  return project;
};

const comment = (paragraphId: string, start: number, end: number, quote: string) =>
  ({ paragraphId, kind: "comment", start, end, quote, body: "Louder?" }) satisfies Omit<
    Annotation,
    "id" | "createdAt"
  >;

const placed = (project: LocalProject) =>
  project
    .snapshot()
    .annotations.map(anchoredAnnotation)
    .map(({ paragraphId, start, end, quote }) => ({ paragraphId, start, end, quote }));

// Stores a copy of the project's only note as another writer's, so re-anchoring keeps its author.
const asCollaboratorsNote = (project: LocalProject) => {
  const store =
    project.doc.getArray<ReturnType<LocalProject["snapshot"]>["annotations"][number]>(
      "annotations",
    );
  const [entry] = store.toArray();
  store.delete(0, 1);
  store.push([{ ...entry, author: { ...entry.author, id: "collaborator" } }]);
  return store.get(0);
};

describe("LocalProject.joinParagraph (#403)", () => {
  it("moves the joined paragraph's notes to its text in the surviving paragraph", async () => {
    const project = await openProject();
    await project.addAnnotation(comment("p1", 5, 19, "opens the door"));
    await project.addAnnotation(comment("p2", 0, 4, "Rain"));

    await project.joinParagraph("p1", "Mara opens the door.Rain hammers the window.", {
      paragraphId: "p2",
      keptFrom: 0,
      offset: 20,
    });
    await project.flushPendingEdits();

    expect(project.snapshot().paragraphs.map(({ id }) => id)).toEqual(["p1", "p3"]);
    expect(placed(project)).toEqual([
      { paragraphId: "p1", start: 5, end: 19, quote: "opens the door" },
      { paragraphId: "p1", start: 20, end: 24, quote: "Rain" },
    ]);
    const moved = project.snapshot().annotations[1];
    expect(moved.payload.paragraphId).toBe("p1");
    expect(await verify(moved)).toBe(true);
  });

  it("shrinks a note to the part of the joined paragraph a selection kept", async () => {
    const project = await openProject();
    await project.addAnnotation(comment("p2", 0, 4, "Rain"));

    await project.joinParagraph("p1", "Mara opens the doorXin hammers the window.", {
      paragraphId: "p2",
      keptFrom: 2,
      offset: 20,
    });
    await project.flushPendingEdits();

    expect(placed(project)).toEqual([{ paragraphId: "p1", start: 20, end: 22, quote: "in" }]);
  });

  it("follows typing made after the join before it commits", async () => {
    const project = await openProject();
    await project.addAnnotation(comment("p2", 0, 4, "Rain"));

    await project.joinParagraph("p1", "Mara opens the door.Rain hammers the window.", {
      paragraphId: "p2",
      keptFrom: 0,
      offset: 20,
    });
    project.updateParagraph("p1", "Mara opens the door. Rain hammers the window.");
    await project.flushPendingEdits();

    expect(placed(project)).toEqual([{ paragraphId: "p1", start: 21, end: 25, quote: "Rain" }]);
  });

  it("keeps a collaborator's note signed by its author, with the move in its anchor", async () => {
    const project = await openProject();
    await project.addAnnotation(comment("p2", 0, 4, "Rain"));
    const original = asCollaboratorsNote(project);

    await project.joinParagraph("p1", "Mara opens the door.Rain hammers the window.", {
      paragraphId: "p2",
      keptFrom: 0,
      offset: 20,
    });
    await project.flushPendingEdits();

    const [moved] = project.snapshot().annotations;
    expect(moved.author.id).toBe("collaborator");
    expect(moved.signature).toBe(original.signature);
    expect(moved.payload.paragraphId).toBe("p2");
    expect(moved.anchor?.payload).toMatchObject({ paragraphId: "p1", start: 20, end: 24 });
    expect(await verify(moved.anchor!)).toBe(true);
    expect(placed(project)).toEqual([{ paragraphId: "p1", start: 20, end: 24, quote: "Rain" }]);
  });

  it("drops the notes of a joined paragraph that kept no text", async () => {
    const project = await openProject();
    await project.addAnnotation(comment("p2", 0, 4, "Rain"));

    await project.joinParagraph("p1", "Mara opens the door.", {
      paragraphId: "p2",
      keptFrom: 24,
      offset: 20,
    });
    await project.flushPendingEdits();

    expect(project.snapshot().paragraphs.map(({ id }) => id)).toEqual(["p1", "p3"]);
    expect(project.snapshot().annotations).toEqual([]);
  });

  it("puts the note back on its own paragraph when the join is undone", async () => {
    const project = await openProject();
    await project.addAnnotation(comment("p2", 0, 4, "Rain"));
    // Past the undo capture timeout, so adding the note is an undo step of its own.
    await new Promise((resolve) => setTimeout(resolve, 600));

    await project.joinParagraph("p1", "Mara opens the door.Rain hammers the window.", {
      paragraphId: "p2",
      keptFrom: 0,
      offset: 20,
    });
    await project.flushPendingEdits();
    while (project.snapshot().paragraphs.length < 3 && project.undo());

    expect(project.snapshot().paragraphs.map(({ text }) => text)).toEqual(
      script.map(({ text }) => text),
    );
    expect(placed(project)).toEqual([{ paragraphId: "p2", start: 0, end: 4, quote: "Rain" }]);
  });

  it("still drops the notes of a paragraph deleted outright", async () => {
    const project = await openProject();
    await project.addAnnotation(comment("p2", 0, 4, "Rain"));
    await project.deleteParagraph("p2");
    expect(project.snapshot().annotations).toEqual([]);
  });
});
