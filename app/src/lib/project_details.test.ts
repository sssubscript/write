import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  hasDetailChanges,
  readDetails,
  readRevisionSets,
  savedTitle,
  writeDetails,
  writeRevisionSets,
} from "./project_details";

const metaMap = () => new Y.Doc().getMap<string>("meta");

describe("savedTitle", () => {
  it("trims the title and falls back to the default when blank", () => {
    expect(savedTitle("  The Long Night ")).toBe("The Long Night");
    expect(savedTitle("   ")).toBe("Untitled screenplay");
  });
});

describe("readDetails", () => {
  it("uses defaults for missing fields", () => {
    expect(readDetails(metaMap())).toEqual({
      title: "Untitled screenplay",
      logline: "",
      genres: [],
      titlePage: [],
    });
  });

  it("reads stored fields", () => {
    const meta = metaMap();
    meta.set("title", "Quiet");
    meta.set("logline", "A cook hides a secret.");
    meta.set("genres", JSON.stringify(["Drama"]));
    meta.set("titlePage", JSON.stringify([{ text: "by", alignment: "Center" }]));
    expect(readDetails(meta)).toEqual({
      title: "Quiet",
      logline: "A cook hides a secret.",
      genres: ["Drama"],
      titlePage: [{ text: "by", alignment: "Center" }],
    });
  });
});

describe("writeDetails", () => {
  it("writes only the named fields", () => {
    const meta = metaMap();
    meta.set("genres", JSON.stringify(["Horror"]));
    writeDetails(meta, { logline: "  Second  " });
    expect(meta.get("logline")).toBe("Second");
    expect(meta.get("genres")).toBe(JSON.stringify(["Horror"]));
    writeDetails(meta, { genres: ["Drama", "Thriller"] });
    expect(meta.get("logline")).toBe("Second");
    expect(meta.get("genres")).toBe(JSON.stringify(["Drama", "Thriller"]));
  });

  it("reports whether there is anything to write", () => {
    expect(hasDetailChanges({})).toBe(false);
    expect(hasDetailChanges({ logline: "" })).toBe(true);
    expect(hasDetailChanges({ genres: [] })).toBe(true);
  });
});

describe("revision sets", () => {
  const revisions = {
    activeSet: "2",
    sets: [{ id: "2", name: "Blue Rev.", mark: "*", color: "Blue", style: "" }],
  };

  it("stores, reads and clears a script's revision sets", () => {
    const meta = metaMap();
    expect(readRevisionSets(meta)).toBeNull();
    writeRevisionSets(meta, revisions);
    expect(readRevisionSets(meta)).toEqual(revisions);
    writeRevisionSets(meta, null);
    expect(readRevisionSets(meta)).toBeNull();
  });

  it("ignores stored values it cannot read", () => {
    const meta = metaMap();
    meta.set("revisions", "{not json");
    expect(readRevisionSets(meta)).toBeNull();
    meta.set("revisions", JSON.stringify({ activeSet: 2, sets: [{ id: "1" }, revisions.sets[0]] }));
    expect(readRevisionSets(meta)).toEqual({ activeSet: null, sets: revisions.sets });
  });
});
