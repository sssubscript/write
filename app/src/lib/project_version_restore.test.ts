import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import type { ScreenplayParagraph } from "./fdx";
import { paragraphText, readParagraph, updateParagraphText } from "./project_document";
import { orderedParagraphs, withOrderKeys } from "./project_paragraph_order";
import type { AnnotationEntry, Checkpoint } from "./project_types";
import {
  findRestorableVersion,
  restoreVersion,
  type VersionStores,
} from "./project_version_commits";

const v0: ScreenplayParagraph[] = [
  { id: "h1", type: "scene-heading", text: "INT. HOUSE - DAY" },
  { id: "a1", type: "action", text: "Ann waits." },
];

const v1: ScreenplayParagraph[] = [
  { id: "h1", type: "scene-heading", text: "INT. HOUSE - DAY" },
  { id: "a1", type: "action", text: "Ann waits. Then leaves." },
  { id: "h2", type: "scene-heading", text: "EXT. YARD - NIGHT" },
  { id: "a2", type: "action", text: "Rain." },
];

const storesOf = (doc: Y.Doc): VersionStores => ({
  meta: doc.getMap<string>("meta"),
  paragraphStore: doc.getArray<Y.Map<unknown>>("paragraphs"),
  annotationStore: doc.getArray<AnnotationEntry>("annotations"),
  checkpointStore: doc.getArray("checkpoints"),
});

const saveVersion = (doc: Y.Doc, id: string, paragraphs: ScreenplayParagraph[]) =>
  storesOf(doc).checkpointStore.push([
    {
      payload: { id, state: { paragraphs, annotations: [] } } as unknown as Checkpoint,
      signature: "",
      publicKey: "",
    } as never,
  ]);

const restore = (doc: Y.Doc, id: string) => {
  const stores = storesOf(doc);
  const version = findRestorableVersion(stores, id);
  if (!version) throw new Error(`no version ${id}`);
  doc.transact(() => restoreVersion(stores, version));
};

const read = (doc: Y.Doc) =>
  orderedParagraphs(storesOf(doc).paragraphStore).map((paragraph) => ({
    id: paragraph.get("id"),
    type: paragraph.get("type"),
    text: paragraphText(paragraph),
  }));

const byId = (doc: Y.Doc, id: string) =>
  storesOf(doc)
    .paragraphStore.toArray()
    .find((paragraph) => paragraph.get("id") === id) as Y.Map<unknown>;

const peers = () => {
  const alice = new Y.Doc();
  alice.clientID = 1;
  const bob = new Y.Doc();
  bob.clientID = 2;
  storesOf(alice).paragraphStore.push(withOrderKeys(v1));
  saveVersion(alice, "v0", v0);
  Y.applyUpdate(bob, Y.encodeStateAsUpdate(alice));
  return { alice, bob };
};

const sync = (a: Y.Doc, b: Y.Doc) => {
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)));
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b, Y.encodeStateVector(a)));
};

describe("restoreVersion", () => {
  it("replaces the script with the version's paragraphs", () => {
    const { alice } = peers();
    restore(alice, "v0");
    expect(read(alice)).toEqual(v0);
    expect(storesOf(alice).meta.get("currentVersionId")).toBe("v0");
  });

  it("gives kept and restored paragraphs the version's revised runs", () => {
    const doc = new Y.Doc();
    storesOf(doc).paragraphStore.push(
      withOrderKeys([
        {
          id: "a1",
          type: "action",
          text: "Ann waits.",
          revisions: [{ start: 0, end: 3, revision: "1" }],
        },
      ]),
    );
    const version: ScreenplayParagraph[] = [
      {
        id: "a1",
        type: "action",
        text: "Ann waits.",
        revisions: [{ start: 4, end: 9, revision: "2" }],
      },
      { id: "a2", type: "action", text: "Rain.", revisions: [{ start: 0, end: 5, revision: "2" }] },
    ];
    saveVersion(doc, "revised", version);
    restore(doc, "revised");
    const restored = orderedParagraphs(storesOf(doc).paragraphStore).map(readParagraph);
    expect(restored.map(({ id, revisions }) => ({ id, revisions }))).toEqual(
      version.map(({ id, revisions }) => ({ id, revisions })),
    );
  });

  it("gives kept and restored paragraphs the version's deleted runs, anchored in their text", () => {
    const doc = new Y.Doc();
    storesOf(doc).paragraphStore.push(
      withOrderKeys([
        {
          id: "a1",
          type: "action",
          text: "Ann waits.",
          deletions: [{ at: 0, text: "So ", revision: "1" }],
        },
        {
          id: "a3",
          type: "action",
          text: "Gone.",
          deletions: [{ at: 0, text: "Old ", revision: "1" }],
        },
      ]),
    );
    const version: ScreenplayParagraph[] = [
      {
        id: "a1",
        type: "action",
        text: "Ann waits.",
        deletions: [{ at: 4, text: "still ", revision: "2" }],
      },
      {
        id: "a2",
        type: "action",
        text: "Rain.",
        deletions: [{ at: 5, text: " Hail.", revision: "2" }],
      },
      { id: "a3", type: "action", text: "Gone." },
    ];
    saveVersion(doc, "revised", version);
    restore(doc, "revised");
    const read = () => orderedParagraphs(storesOf(doc).paragraphStore).map(readParagraph);
    expect(read().map(({ id, deletions }) => ({ id, deletions }))).toEqual(
      version.map(({ id, deletions }) => ({ id, deletions })),
    );
    const a2 = byId(doc, "a2").get("text") as Y.Text;
    a2.insert(0, "Heavy ");
    expect(read()[1].deletions).toEqual([{ at: 11, text: " Hail.", revision: "2" }]);
  });

  it("keeps each kept paragraph's map and shared text", () => {
    const { alice } = peers();
    const heading = byId(alice, "h1");
    const headingText = heading.get("text");
    const action = byId(alice, "a1");
    const actionText = action.get("text");
    restore(alice, "v0");
    expect(byId(alice, "h1")).toBe(heading);
    expect(byId(alice, "h1").get("text")).toBe(headingText);
    expect(byId(alice, "a1")).toBe(action);
    expect(byId(alice, "a1").get("text")).toBe(actionText);
  });

  it("keeps a collaborator's concurrent typing in a restored paragraph", () => {
    const { alice, bob } = peers();
    bob.transact(() => updateParagraphText(byId(bob, "h1"), "INT. HOUSE - DAY BOB"));
    restore(alice, "v0");
    sync(alice, bob);
    expect(read(alice)[0].text).toBe("INT. HOUSE - DAY BOB");
    expect(read(bob)[0].text).toBe("INT. HOUSE - DAY BOB");
    bob.transact(() => updateParagraphText(byId(bob, "h1"), "INT. HOUSE - DAY BOBTYPING"));
    sync(alice, bob);
    const expected = [{ ...v0[0], text: "INT. HOUSE - DAY BOBTYPING" }, v0[1]];
    expect(read(alice)).toEqual(expected);
    expect(read(bob)).toEqual(expected);
  });

  it("changes only the differing text, so concurrent edits elsewhere in it survive", () => {
    const { alice, bob } = peers();
    bob.transact(() => updateParagraphText(byId(bob, "a1"), "Bob: Ann waits. Then leaves."));
    restore(alice, "v0");
    sync(alice, bob);
    expect(read(bob)[1].text).toBe("Bob: Ann waits.");
    expect(read(alice)).toEqual(read(bob));
  });

  it("brings back deleted paragraphs, changed types and the version's order", () => {
    const doc = new Y.Doc();
    storesOf(doc).paragraphStore.push(
      withOrderKeys([
        { id: "a1", type: "character", text: "ANN" },
        { id: "x1", type: "action", text: "Gone soon." },
      ]),
    );
    const reordered: ScreenplayParagraph[] = [v1[2], v1[3], v1[0], v1[1]];
    saveVersion(doc, "v1", reordered);
    restore(doc, "v1");
    expect(read(doc)).toEqual(reordered);
    expect(storesOf(doc).paragraphStore.length).toBe(4);
  });

  it("collapses duplicate paragraph ids in the store and in the version", () => {
    const doc = new Y.Doc();
    const store = storesOf(doc).paragraphStore;
    store.push(withOrderKeys([v0[0], v0[0], v0[1]]));
    const duplicated = [v0[0], v0[1], { ...v0[1], text: "Again." }];
    saveVersion(doc, "v", duplicated);
    restore(doc, "v");
    expect(read(doc)).toEqual(duplicated);
    expect(store.length).toBe(3);
  });
});

describe("scene details in versions", () => {
  it("restores a version's scene titles and summaries onto the kept scene headings", () => {
    const doc = new Y.Doc();
    const titled: ScreenplayParagraph[] = [
      { ...v0[0], sceneTitle: "Waiting", sceneSummary: "Ann waits.\nShe stays." },
      v0[1],
    ];
    storesOf(doc).paragraphStore.push(withOrderKeys(titled));
    saveVersion(doc, "titled", titled);
    saveVersion(doc, "plain", v0);

    restore(doc, "plain");
    expect(readParagraph(byId(doc, "h1"))).toEqual(v0[0]);

    restore(doc, "titled");
    expect(readParagraph(byId(doc, "h1"))).toEqual(titled[0]);
  });
});
