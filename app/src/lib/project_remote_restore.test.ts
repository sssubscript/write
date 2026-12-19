import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import type { Signed } from "./identity";
import { collaboratorRestoredVersion } from "./project_remote_restore";
import type { Checkpoint } from "./project_types";

const checkpoint = (id: string, version: string | undefined) =>
  ({ payload: { id, version }, signature: "", publicKey: "" }) as unknown as Signed<Checkpoint>;

const stores = (doc: Y.Doc) => ({
  meta: doc.getMap<string>("meta"),
  checkpointStore: doc.getArray<Signed<Checkpoint>>("checkpoints"),
});

/** Bob's doc, with Alice's changes applied to it, and what Bob noticed. */
const peers = () => {
  const alice = new Y.Doc();
  const bob = new Y.Doc();
  const noticed: (string | null)[] = [];
  stores(bob).meta.observe((event, transaction) =>
    noticed.push(collaboratorRestoredVersion(event, transaction, stores(bob))),
  );
  alice.on("update", (update: Uint8Array) => Y.applyUpdate(bob, update));
  return { alice, bob, noticed };
};

const save = (doc: Y.Doc, id: string, version?: string) =>
  doc.transact(() => {
    stores(doc).checkpointStore.push([checkpoint(id, version)]);
    stores(doc).meta.set("currentVersionId", id);
  });

describe("collaboratorRestoredVersion", () => {
  it("names the version a collaborator checked out", () => {
    const { alice, noticed } = peers();
    save(alice, "a", "v0");
    save(alice, "b", "v1");
    stores(alice).meta.set("currentVersionId", "a");
    expect(noticed).toEqual([null, null, "v0"]);
  });

  it("ignores the writer's own checkouts and numbers versions without a label as History does", () => {
    const { alice, bob, noticed } = peers();
    save(alice, "a");
    save(alice, "b", "v1");
    stores(alice).meta.set("currentVersionId", "a");
    stores(bob).meta.set("currentVersionId", "b");
    expect(noticed).toEqual([null, null, "v0", null]);
  });

  it("names a version that shares its saved number by the number History shows", () => {
    const { alice, noticed } = peers();
    save(alice, "a", "v0");
    save(alice, "b", "v1");
    alice.transact(() => {
      stores(alice).checkpointStore.push([
        { ...checkpoint("c", "v1"), payload: { id: "c", parent: "a", version: "v1" } } as never,
      ]);
    });
    stores(alice).meta.set("currentVersionId", "c");
    expect(noticed.at(-1)).toBe("v0.0");
  });

  it("ignores other meta changes and a checkout of an unknown version", () => {
    const { alice, noticed } = peers();
    save(alice, "a", "v0");
    stores(alice).meta.set("title", "Pilot");
    stores(alice).meta.set("currentVersionId", "missing");
    stores(alice).meta.delete("currentVersionId");
    expect(noticed).toEqual([null, null, null, null]);
  });
});
