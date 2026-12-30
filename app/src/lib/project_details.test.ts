import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { hasDetailChanges, readDetails, savedTitle, writeDetails } from "./project_details";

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
