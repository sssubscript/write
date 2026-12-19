import { afterEach, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { defaultConfig } from "./config";
import { loadIdentity, type Signed } from "./identity";
import { checkpointVersion, LocalProject } from "./project";
import type { Checkpoint } from "./project_types";
import { versionLabels } from "./project_versions";

const opened: LocalProject[] = [];
afterEach(() => {
  for (const project of opened.splice(0)) project.destroy();
});

const open = async (seedEmpty = true) => {
  const identity = await loadIdentity(defaultConfig);
  const project = await LocalProject.open(identity, defaultConfig, {
    projectId: `version-numbers-${crypto.randomUUID()}`,
    seedEmpty,
  });
  opened.push(project);
  return project;
};

const labels = (project: LocalProject) => {
  const { checkpoints } = project.snapshot();
  return checkpoints.map((entry) => checkpointVersion(entry, checkpoints));
};

const version = (id: string, parent: string | null, label?: string) =>
  ({ payload: { id, parent, version: label } }) as Signed<Checkpoint>;

describe("versionLabels", () => {
  it("keeps every saved label when none repeat", () => {
    const checkpoints = [
      version("a", null, "v0"),
      version("b", "a", "v1"),
      version("c", "a", "v0.0"),
    ];
    expect([...versionLabels(checkpoints).values()]).toEqual(["v0", "v1", "v0.0"]);
  });

  it("numbers a later version with a repeated label as saved after the others", () => {
    const checkpoints = [
      version("a", null, "v0"),
      version("b", "a", "v1"),
      version("c", "a", "v1"),
      version("d", "b", "v2"),
      version("e", "c", "v2"),
    ];
    expect([...versionLabels(checkpoints).values()]).toEqual(["v0", "v1", "v0.0", "v2", "v0.1"]);
  });

  it("never relabels earlier versions when one is added at the end", () => {
    const checkpoints = [
      version("a", null, "v0"),
      version("b", "a", "v1"),
      version("c", "a", "v1"),
    ];
    const before = [...versionLabels(checkpoints).values()];
    const after = [...versionLabels([...checkpoints, version("d", "c", "v0.3")]).values()];
    expect(after.slice(0, 3)).toEqual(before);
    expect(after).toEqual(["v0", "v1", "v0.0", "v0.3"]);
  });

  it("numbers a repeated label without a known parent on the main line", () => {
    const checkpoints = [
      version("a", null, "v0"),
      version("b", null, "v0"),
      version("c", "a", "v0.0"),
      version("d", "missing", "v0.0"),
    ];
    expect([...versionLabels(checkpoints).values()]).toEqual(["v0", "v1", "v0.0", "v2"]);
  });
});

describe("saving versions at the same moment (#350)", () => {
  it("gives overlapping saves in one tab their own numbers", async () => {
    const project = await open();
    await project.checkpoint("First");
    project.updateParagraph(project.snapshot().paragraphs[0].id, "Changed.");
    await Promise.all([project.checkpoint("Dialog"), project.checkpoint("Shortcut")]);
    expect(labels(project)).toEqual(["v0", "v1", "v2"]);
    const [, second, third] = project.snapshot().checkpoints;
    expect(third.payload.parent).toBe(second.payload.id);
  });

  it("keeps saving after a save fails", async () => {
    const project = await open();
    const failing = project as unknown as { commitNow: () => Promise<never> };
    const commitNow = failing.commitNow;
    failing.commitNow = () => Promise.reject(new Error("signing failed"));
    await expect(project.checkpoint("Fails")).rejects.toThrow("signing failed");
    failing.commitNow = commitNow;
    await project.checkpoint("Works");
    expect(labels(project)).toEqual(["v0"]);
  });

  it("shows every writer the same distinct numbers after both save at once", async () => {
    const alice = await open();
    await alice.checkpoint("Start");
    const bob = await open(false);
    const sync = () => {
      Y.applyUpdate(bob.doc, Y.encodeStateAsUpdate(alice.doc, Y.encodeStateVector(bob.doc)));
      Y.applyUpdate(alice.doc, Y.encodeStateAsUpdate(bob.doc, Y.encodeStateVector(alice.doc)));
    };
    sync();

    for (let round = 0; round < 3; round += 1) {
      await Promise.all([alice.checkpoint("Alice"), bob.checkpoint("Bob")]);
      sync();
    }

    expect(alice.snapshot().checkpoints).toHaveLength(7);
    expect(labels(alice)).toEqual(labels(bob));
    expect(new Set(labels(alice)).size).toBe(7);
  });
});
