import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import type { Signed } from "./identity";
import {
  anchoredAnnotation,
  annotationsAfterEdit,
  deletableAnnotation,
  replaceParagraphAnnotations,
} from "./project_annotations";
import type { Annotation } from "./project_types";

const annotation = (id: string, start: number, end: number, text: string): Annotation => ({
  id,
  paragraphId: "p1",
  kind: "highlight",
  start,
  end,
  quote: text.slice(start, end),
  body: "",
  createdAt: "2026-01-01T00:00:00.000Z",
});

const signed = <T>(payload: T, authorId = "me") =>
  ({ payload, author: { id: authorId }, signature: `sig-${authorId}` }) as unknown as Signed<T>;

const text = "Rain falls on the roof.";
const rain = signed(annotation("rain", 0, 4, text));
const roof = signed(annotation("roof", 18, 22, text));

describe("annotationsAfterEdit", () => {
  it("is null when the edit leaves every annotation where it was", async () => {
    const sign = vi.fn();
    const edit = { after: `${text}!`, changes: [{ index: 23, deleteCount: 0, insert: "!" }] };
    expect(await annotationsAfterEdit([rain, roof], edit, sign)).toBeNull();
    expect(sign).not.toHaveBeenCalled();
  });

  it("re-signs only the editor's own annotations the edit moved, keeping the others as signed", async () => {
    const sign = vi.fn(async <T>(payload: T) => ({ ...signed(payload), resigned: true }));
    const edit = {
      after: "Rain falls on the old roof.",
      changes: [{ index: 14, deleteCount: 0, insert: "old " }],
    };
    const result = await annotationsAfterEdit([rain, roof], edit, sign, "me");
    expect(result?.[0]).toBe(rain);
    expect(result?.[1]).toMatchObject({
      payload: { ...roof.payload, start: 22, end: 26, quote: "roof" },
      resigned: true,
    });
    expect(sign).toHaveBeenCalledTimes(1);
  });

  it("keeps a collaborator's signed note and anchors its new position under the editor (#285)", async () => {
    const bobs = signed(annotation("roof", 18, 22, text), "bob");
    const sign = vi.fn(async <T>(payload: T) => signed(payload, "alice"));
    const edit = {
      after: "Rain falls on the old roof.",
      changes: [{ index: 14, deleteCount: 0, insert: "old " }],
    };
    const [moved] = (await annotationsAfterEdit([bobs], edit, sign, "alice")) ?? [];
    expect(moved.payload).toBe(bobs.payload);
    expect(moved.author).toBe(bobs.author);
    expect(moved.signature).toBe(bobs.signature);
    expect(moved.anchor?.author.id).toBe("alice");
    expect(moved.anchor?.payload).toMatchObject({ annotationId: "roof", start: 22, end: 26 });
    expect(anchoredAnnotation(moved)).toEqual({
      ...bobs.payload,
      start: 22,
      end: 26,
      quote: "roof",
    });

    // A later edit moves it from its anchored position, still under Bob's signature.
    const again = await annotationsAfterEdit(
      [moved],
      { after: `A ${edit.after}`, changes: [{ index: 0, deleteCount: 0, insert: "A " }] },
      sign,
      "alice",
    );
    expect(again?.[0].signature).toBe(bobs.signature);
    expect(anchoredAnnotation(again![0])).toMatchObject({ start: 24, end: 28, quote: "roof" });
  });

  it("ignores an anchor that names a different note", () => {
    const anchor = signed({ annotationId: "rain", start: 1, end: 2, quote: "a", createdAt: "" });
    expect(anchoredAnnotation({ ...roof, anchor })).toBe(roof.payload);
  });
});

describe("replaceParagraphAnnotations", () => {
  const scene = signed({
    ...annotation("int", 0, 3, "INT. LIGHTHOUSE - NIGHT"),
    paragraphId: "p1",
  });
  const action = signed({
    ...annotation("mar", 0, 3, "Mara climbs the stairs."),
    paragraphId: "p2",
  });
  const shifted = (entry: Signed<Annotation>) =>
    ({
      payload: { ...entry.payload, start: entry.payload.start + 1, end: entry.payload.end + 1 },
      resigned: true,
    }) as Signed<Annotation>;
  const replace = (doc: Y.Doc, entry: Signed<Annotation>) => {
    const store = doc.getArray<Signed<Annotation>>("annotations");
    const previous = store
      .toArray()
      .filter((a) => a.payload.paragraphId === entry.payload.paragraphId);
    replaceParagraphAnnotations(store, previous, [shifted(entry)]);
  };
  const ids = (doc: Y.Doc) =>
    doc
      .getArray<Signed<Annotation>>("annotations")
      .toArray()
      .map((entry) => `${entry.payload.id}@${entry.payload.start}`);

  it("keeps one copy of each note when two peers re-sign different paragraphs concurrently", () => {
    const alice = new Y.Doc();
    alice.getArray<Signed<Annotation>>("annotations").push([scene, action]);
    const bob = new Y.Doc();
    Y.applyUpdate(bob, Y.encodeStateAsUpdate(alice));

    replace(alice, scene);
    replace(bob, action);
    Y.applyUpdate(bob, Y.encodeStateAsUpdate(alice));
    Y.applyUpdate(alice, Y.encodeStateAsUpdate(bob));

    expect(ids(alice)).toEqual(["int@1", "mar@1"]);
    expect(ids(bob)).toEqual(["int@1", "mar@1"]);
  });

  it("drops notes the edit removed and leaves unchanged and newer ones in place", () => {
    const doc = new Y.Doc();
    const store = doc.getArray<Signed<Annotation>>("annotations");
    store.push([rain, roof, action]);
    const previous = [rain, roof];
    const added = signed(annotation("new", 5, 10, text));
    store.push([added]);

    replaceParagraphAnnotations(store, previous, [rain]);

    expect(store.toArray()).toEqual([rain, action, added]);
  });
});

describe("deletableAnnotation", () => {
  const theirs = signed(annotation("theirs", 5, 10, text), "them");

  it("finds a note its author may delete", () => {
    expect(deletableAnnotation([rain, theirs], "rain", "me")).toBe(rain);
  });

  it("is undefined for someone else's note or a missing one", () => {
    expect(deletableAnnotation([rain, theirs], "theirs", "me")).toBeUndefined();
    expect(deletableAnnotation([rain, theirs], "missing", "me")).toBeUndefined();
  });
});
