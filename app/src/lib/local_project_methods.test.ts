import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { defaultConfig, type WriteConfig } from "./config";
import type { ScreenplayParagraph } from "./fdx";
import { type DeviceIdentity, digest, loadIdentity, renameIdentity, verify } from "./identity";
import { ResilientIndexeddbPersistence } from "./persistence";
import { type Annotation, checkpointVersion, LocalProject, nextVersionLabel } from "./project";
import { orderedParagraphs } from "./project_paragraph_order";
import { signalingTopicFor } from "./share_room";

type Listener = (...args: unknown[]) => void;

class FakeAwareness {
  states = new Map<number, Record<string, unknown>>();
  private listeners = new Map<string, Set<Listener>>();
  constructor(readonly clientID: number) {
    this.states.set(clientID, {});
  }
  getStates() {
    return this.states;
  }
  setLocalStateField(field: string, value: unknown) {
    this.states.set(this.clientID, { ...this.states.get(this.clientID), [field]: value });
    this.fire("change");
  }
  localState() {
    return this.states.get(this.clientID) ?? {};
  }
  on(event: string, listener: Listener) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event)?.add(listener);
  }
  fire(event: string) {
    for (const listener of this.listeners.get(event) ?? []) listener();
  }
}

const providers = vi.hoisted(() => [] as FakeProvider[]);

type FakeProvider = {
  room: string;
  doc: Y.Doc;
  options: {
    signaling: string[];
    password?: string;
    peerOpts: { config: { iceServers: RTCIceServer[] } };
  };
  awareness: FakeAwareness;
  connected: boolean;
  destroyed: boolean;
  signalingConns: Array<{ connected: boolean; unsuccessfulReconnects: number }>;
  fire: (event: string) => void;
  destroy: () => void;
};

vi.mock("y-webrtc", () => ({
  WebrtcProvider: class {
    awareness: FakeAwareness;
    connected = false;
    destroyed = false;
    signalingConns = [{ connected: false, unsuccessfulReconnects: 0 }];
    private listeners = new Map<string, Set<Listener>>();
    constructor(
      readonly room: string,
      readonly doc: Y.Doc,
      readonly options: FakeProvider["options"],
    ) {
      this.awareness = new FakeAwareness(doc.clientID);
      providers.push(this as unknown as FakeProvider);
    }
    on(event: string, listener: Listener) {
      if (!this.listeners.has(event)) this.listeners.set(event, new Set());
      this.listeners.get(event)?.add(listener);
    }
    fire(event: string) {
      for (const listener of this.listeners.get(event) ?? []) listener();
    }
    destroy() {
      this.destroyed = true;
      this.connected = false;
    }
  },
}));

let identity: DeviceIdentity;
const opened: LocalProject[] = [];

beforeAll(async () => {
  identity = await loadIdentity(defaultConfig);
});

afterEach(() => {
  for (const project of opened.splice(0)) project.destroy();
  providers.splice(0);
  vi.useRealTimers();
});

const script: ScreenplayParagraph[] = [
  { id: "scene-1", type: "scene-heading", text: "INT. KITCHEN - NIGHT" },
  { id: "action-1", type: "action", text: "A kettle whistles." },
  { id: "scene-2", type: "scene-heading", text: "EXT. GARDEN - DAY" },
  { id: "action-2", type: "action", text: "Birds." },
  { id: "scene-3", type: "scene-heading", text: "INT. HALL - DUSK" },
];

const openProject = async (
  paragraphs: ScreenplayParagraph[] | undefined = script,
  config = defaultConfig,
) => {
  const project = await LocalProject.open(identity, config, {
    projectId: `methods-${crypto.randomUUID()}`,
    initialTitle: "Pilot",
    initialParagraphs: paragraphs,
  });
  opened.push(project);
  return project;
};

const lastOperation = (project: LocalProject) => project.snapshot().operations.at(-1)!;
const texts = (project: LocalProject) => project.snapshot().paragraphs.map(({ text }) => text);
const ids = (project: LocalProject) => project.snapshot().paragraphs.map(({ id }) => id);

describe("LocalProject metadata", () => {
  it("updates the title, falling back to the default when blank", async () => {
    const project = await openProject();
    const listener = vi.fn();
    project.subscribe(listener);

    expect(project.updateTitle("  The Long Night  ")).toBe("The Long Night");
    expect(project.snapshot().title).toBe("The Long Night");
    expect(project.snapshot().hasUnsavedChanges).toBe(true);
    expect(listener).toHaveBeenCalled();

    expect(project.updateTitle("   ")).toBe("Untitled screenplay");
    expect(project.snapshot().title).toBe("Untitled screenplay");
  });

  it("stores trimmed logline and genres", async () => {
    const project = await openProject();
    project.updateDetails({ logline: "  A cook hides a secret.  ", genres: ["Drama", "Thriller"] });
    const snapshot = project.snapshot();
    expect(snapshot.logline).toBe("A cook hides a secret.");
    expect(snapshot.genres).toEqual(["Drama", "Thriller"]);
    expect(await project.archive()).toMatchObject({
      schema: "org.subscript.signed-draft/v1",
      owner: identity.id,
      title: "Pilot",
      logline: "A cook hides a secret.",
      genres: ["Drama", "Thriller"],
      paragraphs: script,
    });
  });

  it("updates only the details fields it is given", async () => {
    const project = await openProject();
    project.updateDetails({ logline: "First", genres: ["Drama"] });
    project.updateDetails({ genres: ["Drama", "Horror"] });
    expect(project.snapshot()).toMatchObject({ logline: "First", genres: ["Drama", "Horror"] });
    project.updateDetails({ logline: "Second" });
    expect(project.snapshot()).toMatchObject({ logline: "Second", genres: ["Drama", "Horror"] });

    const listener = vi.fn();
    project.subscribe(listener);
    project.updateDetails({});
    expect(listener).not.toHaveBeenCalled();
  });

  it("unsubscribes listeners", async () => {
    const project = await openProject();
    const listener = vi.fn();
    const unsubscribe = project.subscribe(listener);
    unsubscribe();
    project.updateTitle("Quiet");
    expect(listener).not.toHaveBeenCalled();
  });
});

describe("LocalProject text edits and history", () => {
  it("signs pending text edits before building the archive", async () => {
    const project = await openProject();
    project.updateParagraph("action-1", "A kettle screams.");

    const archive = await project.archive();

    expect(archive.paragraphs[1].text).toBe("A kettle screams.");
    expect(archive.operations.at(-1)?.payload).toMatchObject({
      kind: "edit",
      paragraphId: "action-1",
      after: await digest("A kettle screams."),
    });
  });

  it("commits pending text as one signed edit when flushed", async () => {
    const project = await openProject();
    project.updateParagraph("action-1", "A kettle screams.");
    project.updateParagraph("action-1", "A kettle screams loudly.");
    project.updateParagraph("missing", "ignored");
    project.updateParagraph("action-2", "Birds.");

    expect(texts(project)[1]).toBe("A kettle screams loudly.");
    expect(project.snapshot().operations).toHaveLength(1);

    await project.flushPendingEdits();

    const operation = lastOperation(project);
    expect(operation.payload).toMatchObject({
      kind: "edit",
      paragraphId: "action-1",
      before: await digest("A kettle whistles."),
      after: await digest("A kettle screams loudly."),
    });
    expect(operation.payload.changes).toHaveLength(2);
    expect(operation.author.id).toBe(identity.id);
    expect(await verify(operation)).toBe(true);
    expect(project.snapshot().operations).toHaveLength(2);
  });

  it("skips signing when an edit returns to the original text", async () => {
    const project = await openProject();
    project.updateParagraph("action-2", "Bees.");
    project.updateParagraph("action-2", "Birds.");
    await project.flushPendingEdits();
    expect(project.snapshot().operations.map(({ payload }) => payload.kind)).toEqual(["import"]);
  });

  it("signs an edit once when it is committed again while the first commit is in flight", async () => {
    const project = await openProject();
    project.updateParagraph("action-2", "Crows.");
    await Promise.all([project.commitParagraph("action-2"), project.commitParagraph("action-2")]);
    expect(project.snapshot().operations.map(({ payload }) => payload.kind)).toEqual([
      "import",
      "edit",
    ]);
  });

  it("commits automatically after the edit debounce", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const project = await openProject();
    project.updateParagraph("action-2", "Crows.");
    await vi.advanceTimersByTimeAsync(400);
    await project.flushPendingEdits();
    expect(lastOperation(project).payload).toMatchObject({ kind: "edit", paragraphId: "action-2" });
  });

  it("undoes and redoes several edits, discarding pending text commits", async () => {
    const project = await openProject();
    expect(project.undo()).toBe(false);
    expect(project.redo()).toBe(false);

    project.updateParagraph("action-1", "First.");
    await project.flushPendingEdits();
    await project.changeParagraphType("action-1", "dialogue");
    await project.insertParagraph("action-1", "parenthetical");
    await project.flushPendingEdits();
    expect(project.snapshot().canUndo).toBe(true);

    expect(project.undo()).toBe(true);
    expect(project.snapshot().paragraphs).toHaveLength(5);
    // The text edit and the type change land within the capture window, so they undo together.
    expect(project.undo()).toBe(true);
    expect(project.snapshot().paragraphs[1]).toMatchObject({
      type: "action",
      text: "A kettle whistles.",
    });
    expect(project.undo()).toBe(false);
    expect(project.snapshot().canRedo).toBe(true);

    expect(project.redo()).toBe(true);
    expect(project.snapshot().paragraphs[1]).toMatchObject({ type: "dialogue", text: "First." });

    expect(project.redo()).toBe(true);
    expect(project.snapshot().paragraphs).toHaveLength(6);

    project.updateParagraph("action-2", "Pending.");
    const operationCount = project.snapshot().operations.length;
    expect(project.undo()).toBe(true);
    expect(texts(project)).toContain("Birds.");
    await project.flushPendingEdits();
    expect(project.snapshot().operations).toHaveLength(operationCount);
  });

  it("moves annotations with edits and re-signs the changed ones", async () => {
    const project = await openProject();
    await project.addAnnotation({
      paragraphId: "action-1",
      kind: "comment",
      start: 2,
      end: 8,
      quote: "kettle",
      body: "Which kettle?",
    });
    await project.addAnnotation({
      paragraphId: "action-2",
      kind: "highlight",
      start: 0,
      end: 5,
      quote: "Birds",
      body: "",
    });
    const [original, untouched] = project.snapshot().annotations;

    project.updateParagraph("action-1", "Then a kettle whistles.");
    await project.flushPendingEdits();

    // The re-signed note keeps its place in the shared list (#286).
    const [moved, kept] = project.snapshot().annotations;
    expect(kept).toEqual(untouched);
    expect(moved.payload).toMatchObject({
      id: original.payload.id,
      start: 7,
      end: 13,
      quote: "kettle",
    });
    expect(moved.signature).not.toBe(original.signature);
    expect(await verify(moved)).toBe(true);
  });
  it("keeps one note, on the merged text, after concurrent edits in its paragraph (#294)", async () => {
    const alice = await openProject();
    await alice.addAnnotation({
      paragraphId: "action-1",
      kind: "comment",
      start: 2,
      end: 8,
      quote: "kettle",
      body: "Which kettle?",
    });
    const bob = await LocalProject.open(identity, defaultConfig, {
      projectId: `methods-${crypto.randomUUID()}`,
      seedEmpty: false,
    });
    opened.push(bob);
    const sync = () => {
      Y.applyUpdate(bob.doc, Y.encodeStateAsUpdate(alice.doc, Y.encodeStateVector(bob.doc)));
      Y.applyUpdate(alice.doc, Y.encodeStateAsUpdate(bob.doc, Y.encodeStateVector(alice.doc)));
    };
    sync();

    alice.updateParagraph("action-1", "Oh A kettle whistles.");
    bob.updateParagraph("action-1", "Hey A kettle whistles.");
    await Promise.all([alice.flushPendingEdits(), bob.flushPendingEdits()]);
    sync();

    const stored = (project: LocalProject) =>
      project.doc.getArray<{ payload: Annotation; anchor?: { payload: Annotation } }>(
        "annotations",
      );
    const placed = (project: LocalProject) =>
      stored(project)
        .toArray()
        .map(({ payload, anchor }) => ({ ...payload, ...anchor?.payload }))
        .map(({ start, end, quote }) => ({ start, end, quote }));
    await vi.waitFor(() => {
      sync();
      expect(stored(alice).length).toBe(1);
      expect(stored(bob).length).toBe(1);
    });
    const text = texts(alice)[1];
    expect(texts(bob)[1]).toBe(text);
    expect(placed(alice)).toEqual(placed(bob));
    const [{ start, end, quote }] = placed(alice);
    expect(quote).toBe("kettle");
    expect(text.slice(start, end)).toBe("kettle");
    expect(alice.snapshot().annotations).toHaveLength(1);
  });
});

describe("LocalProject structure changes", () => {
  it("inserts paragraphs after a given paragraph or at the end", async () => {
    const project = await openProject();
    const inserted = await project.insertParagraph("scene-1", "action");
    expect(ids(project)[1]).toBe(inserted);
    await project.flushPendingEdits();
    expect(lastOperation(project).payload).toMatchObject({ kind: "insert", paragraphId: inserted });
    expect(await verify(lastOperation(project))).toBe(true);

    const appended = await project.insertParagraph("missing", "transition");
    expect(project.snapshot().paragraphs.at(-1)).toEqual({
      id: appended,
      type: "transition",
      text: "",
    });
  });

  it("inserts several paragraphs as one change, each signed with its text (#326)", async () => {
    const project = await openProject();
    const count = project.snapshot().operations.length;
    const single = await openProject();
    const singleListener = vi.fn();
    single.subscribe(singleListener);
    single.insertParagraphs("scene-1", [{ type: "action", text: "Steam rises." }]);
    const perInsert = singleListener.mock.calls.length;
    const listener = vi.fn();
    project.subscribe(listener);
    // The editor re-renders on each notification, so a longer run must not add any.
    const inserted = project.insertParagraphs("scene-1", [
      { type: "action", text: "Steam rises." },
      { type: "scene-heading", text: "INT. STUDY - NIGHT" },
      { type: "action", text: "Papers." },
    ]);
    expect(listener).toHaveBeenCalledTimes(perInsert);
    expect(ids(project)).toEqual([
      "scene-1",
      ...inserted,
      "action-1",
      "scene-2",
      "action-2",
      "scene-3",
    ]);
    // The pasted heading starts a scene that takes the rest of the one it landed in.
    expect(texts(project).slice(1, 5)).toEqual([
      "Steam rises.",
      "INT. STUDY - NIGHT",
      "Papers.",
      "A kettle whistles.",
    ]);

    await project.flushPendingEdits();
    const operations = project.snapshot().operations.slice(count);
    expect(operations.map(({ payload }) => [payload.kind, payload.paragraphId])).toEqual(
      inserted.map((id) => ["insert", id]),
    );
    expect(operations[0].payload.after).toBe(
      await digest({
        afterId: "scene-1",
        paragraph: { id: inserted[0], type: "action", text: "Steam rises." },
      }),
    );
    for (const operation of operations) expect(await verify(operation)).toBe(true);

    expect(project.undo()).toBe(true);
    expect(ids(project)).toEqual(script.map(({ id }) => id));
    expect(project.insertParagraphs("missing", [])).toEqual([]);
  });

  it("inserts paragraphs before a given paragraph or at the end", async () => {
    const project = await openProject();
    const first = ids(project)[0];
    const inserted = await project.insertParagraphBefore(first, "scene-heading");
    expect(ids(project).slice(0, 2)).toEqual([inserted, first]);
    await project.flushPendingEdits();
    expect(lastOperation(project).payload).toMatchObject({ kind: "insert", paragraphId: inserted });
    expect(await verify(lastOperation(project))).toBe(true);

    const appended = await project.insertParagraphBefore("missing", "transition");
    expect(ids(project).at(-1)).toBe(appended);
  });

  it("moves a scene with its paragraphs and signs the reorder", async () => {
    const project = await openProject();
    const before = ids(project);
    expect(await project.moveScene("scene-2", "scene-1")).toBe(true);
    const after = ids(project);
    expect(after).toEqual(["scene-2", "action-2", "scene-1", "action-1", "scene-3"]);
    expect(lastOperation(project).payload).toMatchObject({
      kind: "move",
      paragraphId: "scene-2",
      before: await digest(before),
      after: await digest(after),
    });
    expect(texts(project)[0]).toBe("EXT. GARDEN - DAY");

    const count = project.snapshot().operations.length;
    expect(await project.moveScene("scene-2", "scene-2")).toBe(false);
    expect(await project.moveScene("action-1", null)).toBe(false);
    expect(project.snapshot().operations).toHaveLength(count);
  });

  it("undoes and redoes a scene move", async () => {
    const project = await openProject();
    const before = ids(project);
    await project.moveScene("scene-2", "scene-1");
    const after = ids(project);
    expect(project.undo()).toBe(true);
    expect(ids(project)).toEqual(before);
    expect(project.redo()).toBe(true);
    expect(ids(project)).toEqual(after);
    expect(texts(project)[0]).toBe("EXT. GARDEN - DAY");
  });

  it("keeps one copy of a scene that a peer moved concurrently", async () => {
    const project = await openProject();
    const peer = new Y.Doc();
    Y.applyUpdate(peer, Y.encodeStateAsUpdate(project.doc));
    const peerParagraphs = peer.getArray<Y.Map<unknown>>("paragraphs");
    // A peer on a version before order keys re-inserts its own copy of scene-2 at the end.
    peer.transact(() => {
      const scene = peerParagraphs.slice(2, 4).map((paragraph) => paragraph.clone());
      peerParagraphs.delete(2, 2);
      peerParagraphs.push(scene);
    });
    await project.moveScene("scene-2", "scene-1");
    Y.applyUpdate(project.doc, Y.encodeStateAsUpdate(peer, Y.encodeStateVector(project.doc)));
    Y.applyUpdate(peer, Y.encodeStateAsUpdate(project.doc, Y.encodeStateVector(peer)));

    expect([...ids(project)].sort()).toEqual(
      ["scene-1", "action-1", "scene-2", "action-2", "scene-3"].sort(),
    );
    expect(orderedParagraphs(peerParagraphs).map((paragraph) => paragraph.get("id"))).toEqual(
      ids(project),
    );
  });

  it("keeps a peer's concurrent edit inside the scene it moves", async () => {
    const project = await openProject();
    const peer = new Y.Doc();
    Y.applyUpdate(peer, Y.encodeStateAsUpdate(project.doc));
    const peerParagraphs = peer.getArray<Y.Map<unknown>>("paragraphs");
    const peerText = peerParagraphs
      .toArray()
      .find((paragraph) => paragraph.get("id") === "action-2")
      ?.get("text") as Y.Text;
    peerText.insert(peerText.length, " PEER EDIT");
    const before = texts(project)[3];
    await project.moveScene("scene-2", "scene-1");
    Y.applyUpdate(project.doc, Y.encodeStateAsUpdate(peer, Y.encodeStateVector(project.doc)));
    Y.applyUpdate(peer, Y.encodeStateAsUpdate(project.doc, Y.encodeStateVector(peer)));

    expect(ids(project)).toEqual(["scene-2", "action-2", "scene-1", "action-1", "scene-3"]);
    expect(texts(project)[1]).toBe(`${before} PEER EDIT`);
    expect(orderedParagraphs(peerParagraphs).map((paragraph) => paragraph.get("id"))).toEqual(
      ids(project),
    );
  });

  it("deletes paragraphs and returns the previous paragraph id", async () => {
    const project = await openProject();
    const removed = project.snapshot().paragraphs[1];
    expect(await project.deleteParagraph("action-1")).toBe("scene-1");
    expect(ids(project)).not.toContain("action-1");
    await project.flushPendingEdits();
    expect(lastOperation(project).payload).toMatchObject({
      kind: "delete",
      paragraphId: "action-1",
      before: await digest(removed),
      after: await digest(null),
    });
    expect(await project.deleteParagraph("scene-1")).toBe("scene-1");
    expect(await project.deleteParagraph("missing")).toBeNull();
  });

  it("changes the structure before its operation is signed (#229)", async () => {
    const project = await openProject();
    const count = project.snapshot().operations.length;
    // A signature can wait on a token refresh; the paragraphs must not.
    const inserting = project.insertParagraph("scene-1", "action");
    const insertingBefore = project.insertParagraphBefore("scene-1", "transition");
    const retyping = project.changeParagraphType("action-2", "character");
    const deleting = project.deleteParagraph("scene-3");
    expect(ids(project)).toHaveLength(6);
    expect(ids(project)).not.toContain("scene-3");
    expect(project.snapshot().paragraphs.map(({ type }) => type)).toEqual([
      "transition",
      "scene-heading",
      "action",
      "action",
      "scene-heading",
      "character",
    ]);
    expect(project.snapshot().operations).toHaveLength(count);

    await Promise.all([inserting, insertingBefore, retyping, deleting]);
    await project.flushPendingEdits();
    const kinds = project
      .snapshot()
      .operations.slice(count)
      .map(({ payload }) => payload.kind);
    expect(kinds.sort()).toEqual(["delete", "insert", "insert", "type"]);
    for (const operation of project.snapshot().operations.slice(count))
      expect(await verify(operation)).toBe(true);
  });

  it("refuses to delete the last paragraph", async () => {
    const project = await openProject([{ id: "only", type: "action", text: "Alone." }]);
    expect(await project.deleteParagraph("only")).toBeNull();
    expect(ids(project)).toEqual(["only"]);
  });

  it("changes paragraph types only when they differ", async () => {
    const project = await openProject();
    await project.changeParagraphType("action-2", "character");
    expect(project.snapshot().paragraphs[3].type).toBe("character");
    await project.flushPendingEdits();
    expect(lastOperation(project).payload).toMatchObject({
      kind: "type",
      paragraphId: "action-2",
      before: await digest("action"),
      after: await digest("character"),
    });
    const count = project.snapshot().operations.length;
    await project.changeParagraphType("action-2", "character");
    await project.changeParagraphType("missing", "action");
    expect(project.snapshot().operations).toHaveLength(count);
  });

  it("makes and breaks dual dialogue, logged and undoable", async () => {
    const project = await openProject([
      { id: "ada", type: "character", text: "ADA" },
      { id: "ada-line", type: "dialogue", text: "Left." },
      { id: "lin", type: "character", text: "LIN" },
      { id: "lin-line", type: "dialogue", text: "Right." },
    ]);
    await project.setDualDialogue("lin", true);
    expect(project.snapshot().paragraphs[2]).toMatchObject({ id: "lin", dual: true });
    await project.flushPendingEdits();
    expect(lastOperation(project).payload).toMatchObject({
      kind: "dual",
      paragraphId: "lin",
      before: await digest(false),
      after: await digest(true),
    });
    const count = project.snapshot().operations.length;
    await project.setDualDialogue("lin", true);
    await project.setDualDialogue("missing", true);
    expect(project.snapshot().operations).toHaveLength(count);

    expect(project.undo()).toBe(true);
    expect(project.snapshot().paragraphs[2].dual).toBeUndefined();
    expect(project.redo()).toBe(true);
    expect(project.snapshot().paragraphs[2].dual).toBe(true);

    await project.setDualDialogue("lin", false);
    expect(project.snapshot().paragraphs[2].dual).toBeUndefined();
  });

  it("keeps imported dual dialogue in the document", async () => {
    const project = await openProject([
      { id: "ada", type: "character", text: "ADA" },
      { id: "lin", type: "character", text: "LIN", dual: true },
    ]);
    expect(project.snapshot().paragraphs[1].dual).toBe(true);
  });

  it("keeps an imported Final Draft type until the writer changes the paragraph's type", async () => {
    const project = await openProject([
      { id: "scene", type: "scene-heading", text: "INT. STAGE - NIGHT" },
      { id: "cast", type: "action", text: "MARA, a singer", fdxType: "Cast List" },
      { id: "teaser", type: "action", text: "Cold open.", fdxType: "Teaser" },
    ]);
    expect(project.snapshot().paragraphs.slice(1)).toMatchObject([
      { type: "action", fdxType: "Cast List" },
      { type: "action", fdxType: "Teaser" },
    ]);

    await project.changeParagraphType("cast", "lyrics");
    expect(project.snapshot().paragraphs[1]).toEqual({
      id: "cast",
      type: "lyrics",
      text: "MARA, a singer",
    });
    // Choosing Action, the type it is already edited as, makes it plain Action.
    await project.changeParagraphType("teaser", "action");
    expect(project.snapshot().paragraphs[2]).not.toHaveProperty("fdxType");
    await project.flushPendingEdits();
    // Both type changes are signed concurrently, so either may be logged last.
    const typeChanges = project
      .snapshot()
      .operations.map(({ payload }) => payload)
      .filter((payload) => payload.kind === "type");
    expect(
      typeChanges.map((payload) => "paragraphId" in payload && payload.paragraphId).sort(),
    ).toEqual(["cast", "teaser"]);

    expect(project.undo()).toBe(true);
    expect(project.snapshot().paragraphs[2]).toMatchObject({ fdxType: "Teaser" });
  });
});

describe("LocalProject annotations", () => {
  const note: Omit<Annotation, "id" | "createdAt"> = {
    paragraphId: "action-1",
    kind: "replace",
    start: 2,
    end: 8,
    quote: "kettle",
    body: "",
    replacement: "teapot",
  };

  it("adds signed annotations with an annotate operation", async () => {
    const project = await openProject();
    await project.addAnnotation(note);
    const [annotation] = project.snapshot().annotations;
    expect(annotation.payload).toMatchObject(note);
    expect(annotation.author.id).toBe(identity.id);
    expect(await verify(annotation)).toBe(true);
    expect(lastOperation(project).payload).toMatchObject({
      kind: "annotate",
      paragraphId: "action-1",
      after: await digest(annotation.payload),
      createdAt: annotation.payload.createdAt,
    });
  });

  it("keeps the range of a note added while its paragraph has a pending edit", async () => {
    const project = await openProject();
    project.updateParagraph("action-1", "Then a kettle whistles.");
    await project.addAnnotation({ ...note, start: 7, end: 13 });
    await project.flushPendingEdits();

    const [annotation] = project.snapshot().annotations;
    expect(annotation.payload).toMatchObject({ start: 7, end: 13, quote: "kettle" });
    expect(await verify(annotation)).toBe(true);
  });

  it("deletes only the author's own annotations", async () => {
    const project = await openProject();
    await project.addAnnotation(note);
    const [annotation] = project.snapshot().annotations;
    const foreign = { ...annotation, author: { ...annotation.author, id: "someone-else" } };
    foreign.payload = { ...annotation.payload, id: "foreign" };
    project.doc.getArray("annotations").push([foreign]);

    expect(await project.deleteAnnotation("foreign")).toBe(false);
    expect(await project.deleteAnnotation("missing")).toBe(false);
    expect(await project.deleteAnnotation(annotation.payload.id)).toBe(true);
    expect(project.snapshot().annotations.map(({ payload }) => payload.id)).toEqual(["foreign"]);
    expect(lastOperation(project).payload).toMatchObject({
      kind: "resolve",
      paragraphId: "action-1",
      before: await digest(annotation.payload),
      after: await digest(null),
    });
  });
});

describe("LocalProject versions", () => {
  it("saves manual checkpoints with pending edits and labels them in order", async () => {
    const project = await openProject();
    expect(project.snapshot().hasUnsavedChanges).toBe(true);
    project.updateParagraph("action-2", "Owls.");
    const first = await project.checkpoint("  Draft one  ");

    let snapshot = project.snapshot();
    expect(snapshot.currentVersionId).toBe(first);
    expect(snapshot.hasUnsavedChanges).toBe(false);
    const [checkpoint] = snapshot.checkpoints;
    expect(checkpoint.payload).toMatchObject({
      id: first,
      parent: null,
      version: "v0",
      kind: "manual",
      message: "Draft one",
      operationCount: 2,
    });
    expect(checkpoint.payload.state?.paragraphs[3].text).toBe("Owls.");
    expect(checkpoint.payload.stateHash).toBe(await digest(checkpoint.payload.state));
    expect(await verify(checkpoint)).toBe(true);

    const second = await project.checkpoint("");
    snapshot = project.snapshot();
    expect(snapshot.checkpoints[1].payload).toMatchObject({
      parent: first,
      version: "v1",
      message: "Saved version",
    });
    expect(snapshot.currentVersionId).toBe(second);
    expect(await project.audit()).toEqual({ valid: 4, failed: 0, unchecked: 0, total: 4 });
  });

  it("only saves automatic versions when the state changed", async () => {
    const project = await openProject();
    const first = await project.saveWorkingCopy();
    expect(project.snapshot().checkpoints[0].payload).toMatchObject({
      kind: "auto",
      message: "Saved automatically",
    });
    expect(await project.saveWorkingCopy()).toBe(first);
    expect(await project.commit("", "auto")).toBe(first);
    expect(project.snapshot().checkpoints).toHaveLength(1);

    project.updateTitle("Renamed");
    expect(await project.saveWorkingCopy()).toBe(first);
    project.updateParagraph("action-2", "Gulls.");
    const second = await project.saveWorkingCopy("Autosave");
    expect(second).not.toBe(first);
    expect(project.snapshot().checkpoints[1].payload).toMatchObject({
      id: second,
      message: "Autosave",
    });
  });

  it("does not mark the script unsaved for title or details edits", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const project = await openProject();
    const first = await project.checkpoint("Saved");
    expect(project.snapshot().hasUnsavedChanges).toBe(false);

    project.updateTitle("Alpha Renamed");
    project.updateDetails({ logline: "A cook hides a secret.", genres: ["Drama"] });
    expect(project.snapshot().hasUnsavedChanges).toBe(false);

    await vi.advanceTimersByTimeAsync(10_000);
    const snapshot = project.snapshot();
    expect(snapshot.title).toBe("Alpha Renamed");
    expect(snapshot.checkpoints).toHaveLength(1);
    expect(snapshot.currentVersionId).toBe(first);
    expect(snapshot.hasUnsavedChanges).toBe(false);
  });

  it("keeps text edits unsaved across a later rename until auto-save", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const project = await openProject();
    await project.checkpoint("Saved");
    project.updateParagraph("action-1", "Changed.");
    project.updateTitle("Renamed");
    expect(project.snapshot().hasUnsavedChanges).toBe(true);

    await vi.advanceTimersByTimeAsync(10_000);
    await vi.waitFor(() => expect(project.snapshot().checkpoints).toHaveLength(2));
    expect(project.snapshot().hasUnsavedChanges).toBe(false);
  });

  it("clears the unsaved state when an automatic save finds no script change", async () => {
    const project = await openProject();
    const first = await project.checkpoint("Saved");
    project.updateParagraph("action-1", "Changed.");
    project.updateParagraph("action-1", "A kettle whistles.");
    await project.flushPendingEdits();
    expect(project.snapshot().hasUnsavedChanges).toBe(true);

    expect(await project.saveWorkingCopy()).toBe(first);
    expect(project.snapshot().checkpoints).toHaveLength(1);
    expect(project.snapshot().hasUnsavedChanges).toBe(false);
  });

  it("saves automatically after ten idle seconds", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const project = await openProject();
    project.updateTitle("Idle");
    await vi.advanceTimersByTimeAsync(10_000);
    await vi.waitFor(() => expect(project.snapshot().checkpoints).toHaveLength(1));
    expect(project.snapshot().checkpoints[0].payload.kind).toBe("auto");
  });

  it("restores an earlier version and branches the next save from it", async () => {
    const project = await openProject();
    const first = (await project.checkpoint("One")) as string;
    project.updateParagraph("action-1", "Changed.");
    await project.addAnnotation({
      paragraphId: "action-1",
      kind: "highlight",
      start: 0,
      end: 7,
      quote: "Changed",
      body: "",
    });
    await project.checkpoint("Two");
    project.updateParagraph("action-2", "Unsaved.");

    expect(await project.checkout(first)).toBe(true);
    const snapshot = project.snapshot();
    expect(texts(project)).toEqual(script.map(({ text }) => text));
    expect(snapshot.annotations).toEqual([]);
    expect(snapshot.currentVersionId).toBe(first);
    expect(snapshot.hasUnsavedChanges).toBe(false);
    expect(snapshot.canUndo).toBe(false);

    project.updateParagraph("action-1", "Branch.");
    await project.checkpoint("Branch");
    expect(project.snapshot().checkpoints.at(-1)?.payload).toMatchObject({
      parent: first,
      version: "v0.0",
    });
  });

  it("refuses to restore unknown or stateless versions", async () => {
    const project = await openProject();
    expect(await project.checkout("missing")).toBe(false);
    const id = (await project.checkpoint("Saved")) as string;
    const store = project.doc.getArray<{ payload: { id: string; state?: unknown } }>("checkpoints");
    const [entry] = store.toArray();
    project.doc.transact(() => {
      store.delete(0, 1);
      store.push([{ ...entry, payload: { ...entry.payload, state: undefined } }]);
    });
    expect(await project.checkout(id)).toBe(false);
  });

  it("tells a collaborator about a checkout and keeps their typing in the restored paragraph", async () => {
    const alice = await openProject();
    const first = (await alice.checkpoint("One")) as string;
    alice.updateParagraph("action-1", "Changed.");
    await alice.checkpoint("Two");
    const bob = await LocalProject.open(identity, defaultConfig, {
      projectId: `methods-${crypto.randomUUID()}`,
      seedEmpty: false,
    });
    opened.push(bob);
    const sync = () => {
      Y.applyUpdate(bob.doc, Y.encodeStateAsUpdate(alice.doc, Y.encodeStateVector(bob.doc)));
      Y.applyUpdate(alice.doc, Y.encodeStateAsUpdate(bob.doc, Y.encodeStateVector(alice.doc)));
    };
    sync();
    expect(bob.snapshot().collaboratorRestore).toBeNull();

    const remoteChanges = bob.snapshot().remoteParagraphChanges;
    expect(remoteChanges).toBeGreaterThan(0);
    bob.updateParagraph("scene-1", `${script[0].text} BOB`);
    expect(bob.snapshot().canUndo).toBe(true);
    expect(bob.snapshot().remoteParagraphChanges).toBe(remoteChanges);
    await alice.checkout(first);
    sync();

    expect(texts(bob)).toEqual([
      `${script[0].text} BOB`,
      ...script.slice(1).map(({ text }) => text),
    ]);
    expect(texts(alice)).toEqual(texts(bob));
    expect(bob.snapshot().collaboratorRestore).toBe("v0");
    expect(bob.snapshot().remoteParagraphChanges).toBe(remoteChanges + 1);
    expect(bob.snapshot().canUndo).toBe(false);
    expect(alice.snapshot().collaboratorRestore).toBeNull();

    bob.dismissCollaboratorRestore();
    expect(bob.snapshot().collaboratorRestore).toBeNull();
  });
});

describe("version label edge cases", () => {
  it("falls back to v0 for unparseable versions", () => {
    expect(nextVersionLabel("draft", ["v0", "v1"])).toBe("v0");
  });

  it("branches from an older primary version", () => {
    expect(nextVersionLabel("v1", ["v0", "v1", "v2", "v1.0", "v1.3", "v2.5"])).toBe("v1.4");
    expect(nextVersionLabel("v0", ["v0", "v1"])).toBe("v0.0");
  });

  it("derives labels for checkpoints that lack one", async () => {
    const project = await openProject();
    await project.checkpoint("A");
    await project.checkpoint("B");
    const checkpoints = project.snapshot().checkpoints.map((entry) => ({
      ...entry,
      payload: { ...entry.payload, version: undefined },
    }));
    expect(checkpointVersion(checkpoints[1], checkpoints)).toBe("v1");
    expect(checkpointVersion(checkpoints[0], [])).toBe("v0");
  });
});

describe("LocalProject opening", () => {
  it("migrates plain-string paragraph text into shared text", async () => {
    const projectId = `migrate-${crypto.randomUUID()}`;
    const seed = new Y.Doc();
    const persistence = new ResilientIndexeddbPersistence(`subscript-editor-${projectId}`, seed);
    await persistence.whenSynced;
    const paragraph = (id: string, text?: string) => {
      const map = new Y.Map<unknown>();
      map.set("id", id);
      map.set("type", "action");
      if (text !== undefined) map.set("text", text);
      return map;
    };
    seed.getArray("paragraphs").push([paragraph("legacy", "Old text."), paragraph("empty")]);
    await vi.waitFor(async () => {
      const probe = new Y.Doc();
      const reader = new ResilientIndexeddbPersistence(`subscript-editor-${projectId}`, probe);
      await reader.whenSynced;
      const length = probe.getArray("paragraphs").length;
      await reader.destroy();
      expect(length).toBe(2);
    });
    await persistence.destroy();

    const project = await LocalProject.open(identity, defaultConfig, { projectId });
    opened.push(project);
    const shared = project.doc.getArray<Y.Map<unknown>>("paragraphs").toArray();
    expect(shared.every((entry) => entry.get("text") instanceof Y.Text)).toBe(true);
    expect(texts(project)).toEqual(["Old text.", ""]);
    // Paragraphs from before order keys get keys that keep their array order.
    const keys = shared.map((entry) => entry.get("order"));
    expect(keys.every((key) => typeof key === "string")).toBe(true);
    expect(String(keys[0]) < String(keys[1])).toBe(true);
  });

  it("creates a blank document with a signed create operation", async () => {
    const project = await openProject([]);
    expect(project.snapshot().paragraphs).toHaveLength(1);
    await vi.waitFor(() => expect(project.snapshot().operations).toHaveLength(1));
    expect(lastOperation(project).payload.kind).toBe("create");
  });
});

describe("LocalProject collaboration", () => {
  const turnConfig: WriteConfig = {
    ...defaultConfig,
    signalingUrl: "wss://one.example, wss://two.example",
    turnUrl: "turn:turn.example",
    turnUsername: "user",
    turnCredential: "secret",
  };

  it("connects through the configured signaling and ICE servers", async () => {
    const project = await openProject(script, turnConfig);
    await project.connect("room-1");
    const [provider] = providers;
    expect(provider.room).toBe(await signalingTopicFor("room-1"));
    expect(provider.room).not.toContain("room-1");
    expect(provider.options.password).toBe("room-1");
    expect(provider.doc).toBe(project.doc);
    expect(provider.options.signaling).toEqual(["wss://one.example", "wss://two.example"]);
    expect(provider.options.peerOpts.config.iceServers).toEqual([
      { urls: defaultConfig.stunUrl },
      { urls: "turn:turn.example", username: "user", credential: "secret" },
    ]);
    expect(provider.awareness.localState().author).toEqual({
      id: identity.id,
      name: identity.name,
      color: expect.stringMatching(/^hsl\(\d+ 68% 58%\)$/),
    });
    expect(project.snapshot()).toMatchObject({ peers: 0, connected: false, presences: [] });
  });

  it("omits TURN when it is not configured and replaces an earlier provider", async () => {
    const project = await openProject();
    await project.connect("room-a");
    await project.connect("room-b");
    expect(providers[0].destroyed).toBe(true);
    expect(providers[1].options.peerOpts.config.iceServers).toEqual([
      { urls: defaultConfig.stunUrl },
    ]);
  });

  it("only opens the latest room when connects overlap or disconnect wins the race", async () => {
    const project = await openProject();
    const first = project.connect("room-a");
    const second = project.connect("room-b");
    await Promise.all([first, second]);
    expect(providers).toHaveLength(1);
    expect(providers[0].options.password).toBe("room-b");

    const pending = project.connect("room-c");
    project.disconnect();
    await pending;
    expect(providers).toHaveLength(1);
    expect(project.snapshot().connected).toBe(false);
  });

  it("tracks peers and remote presences", async () => {
    const project = await openProject();
    await project.connect("room");
    const [provider] = providers;
    const author = { id: "peer", name: "Peer", color: "red" };
    provider.awareness.states.set(901, {
      author,
      cursor: { paragraphId: "scene-1", anchor: 1, head: 3 },
    });
    provider.awareness.states.set(902, {});
    provider.connected = true;
    provider.fire("status");

    const snapshot = project.snapshot();
    expect(snapshot.connected).toBe(true);
    expect(snapshot.peers).toBe(2);
    expect(snapshot.presences).toEqual([
      { clientId: 901, author, cursor: { paragraphId: "scene-1", anchor: 1, head: 3 } },
    ]);

    provider.awareness.states.delete(902);
    provider.fire("peers");
    expect(project.snapshot().peers).toBe(1);
  });

  it("tracks whether the room reaches a signaling relay", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const project = await openProject();
    const changes = vi.fn();
    project.subscribe(changes);
    await project.connect("room");
    const [provider] = providers;
    const [conn] = provider.signalingConns;
    expect(project.snapshot().relay).toBe("connecting");

    // A failed relay attempt emits no event, so the room rechecks its relays every second.
    conn.unsuccessfulReconnects = 1;
    changes.mockClear();
    vi.advanceTimersByTime(1000);
    expect(project.snapshot().relay).toBe("unreachable");
    expect(changes).toHaveBeenCalled();

    // An unchanged relay state does not notify subscribers again.
    changes.mockClear();
    vi.advanceTimersByTime(1000);
    expect(changes).not.toHaveBeenCalled();

    conn.connected = true;
    conn.unsuccessfulReconnects = 0;
    vi.advanceTimersByTime(1000);
    expect(project.snapshot().relay).toBe("connected");

    // Leaving the room stops the checks and resets the state for the next room.
    project.disconnect();
    expect(project.snapshot().relay).toBe("connecting");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("publishes and clears the local cursor and pointer", async () => {
    const project = await openProject();
    project.setCursor("scene-1", 0, 0);
    project.clearPointer();

    await project.connect("room");
    const { awareness } = providers[0];
    project.setCursor("action-1", 2, 5);
    project.setPointer(10, 20, 2);
    expect(awareness.localState()).toMatchObject({
      cursor: { paragraphId: "action-1", anchor: 2, head: 5 },
      pointer: { x: 10, y: 20, page: 2 },
    });
    project.clearCursor();
    project.clearPointer();
    expect(awareness.localState()).toMatchObject({ cursor: null, pointer: null });
  });

  it("publishes a renamed identity to collaborators and signs later edits with it", async () => {
    const project = await openProject();
    project.setIdentity(identity);
    await project.connect("room");
    const { awareness } = providers[0];
    expect(awareness.localState().author.name).toBe(identity.name);

    const renamed = await renameIdentity(identity, "Bravo Writer", defaultConfig);
    try {
      project.setIdentity(renamed);
      expect(awareness.localState().author).toEqual({
        id: identity.id,
        name: "Bravo Writer",
        color: expect.stringMatching(/^hsl\(\d+ 68% 58%\)$/),
      });

      project.updateParagraph("action-1", "A kettle screams.");
      await project.flushPendingEdits();
      const operation = lastOperation(project);
      expect(operation.author).toMatchObject({ id: identity.id, name: "Bravo Writer" });
      expect(await verify(operation)).toBe(true);
    } finally {
      await renameIdentity(renamed, identity.name, defaultConfig);
    }
  });

  it("signs a checkpoint started during a rename with the new name (#168)", async () => {
    const project = await openProject();
    project.setIdentity(identity);
    project.updateParagraph("action-1", "A kettle screams.");
    const renamed = await renameIdentity(identity, "Typed Name", defaultConfig);
    try {
      // The rename is still saving when Ctrl/Cmd+S starts the checkpoint, and finishes later.
      const pending = Promise.withResolvers<DeviceIdentity>();
      project.adoptIdentity(pending.promise);
      const saving = project.checkpoint("Saved with keyboard shortcut");
      await new Promise((resolve) => setTimeout(resolve, 50));
      pending.resolve(renamed);
      const checkpointId = await saving;
      const checkpoint = project
        .snapshot()
        .checkpoints.find((entry) => entry.payload.id === checkpointId);
      expect(checkpoint?.author.name).toBe("Typed Name");
      expect(checkpoint && (await verify(checkpoint))).toBe(true);
    } finally {
      await renameIdentity(renamed, identity.name, defaultConfig);
    }
  });

  it("disconnects and resets presence state", async () => {
    const project = await openProject();
    await project.connect("room");
    const [provider] = providers;
    provider.awareness.states.set(5, { author: { id: "x", name: "X", color: "blue" } });
    provider.fire("peers");
    expect(project.snapshot().peers).toBe(1);

    const listener = vi.fn();
    project.subscribe(listener);
    project.disconnect();
    expect(provider.destroyed).toBe(true);
    expect(listener).toHaveBeenCalled();
    expect(project.snapshot()).toMatchObject({ peers: 0, connected: false, presences: [] });
    project.disconnect();
  });
});
