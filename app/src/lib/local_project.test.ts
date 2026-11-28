import { describe, expect, it } from "vitest";
import { defaultConfig } from "./config";
import { loadIdentity } from "./identity";
import { LocalProject } from "./project";

describe("LocalProject.open", () => {
  it("creates a single blank document when an empty project is opened twice concurrently", async () => {
    const identity = await loadIdentity(defaultConfig);
    const projectId = `concurrent-open-${crypto.randomUUID()}`;

    const opened = await Promise.all([
      LocalProject.open(identity, defaultConfig, projectId),
      LocalProject.open(identity, defaultConfig, projectId),
    ]);
    for (const project of opened) project.destroy();

    const reopened = await LocalProject.open(identity, defaultConfig, projectId);
    try {
      expect(reopened.snapshot().paragraphs).toHaveLength(1);
    } finally {
      reopened.destroy();
    }
  });

  it("opens an empty project with initial paragraphs as an import", async () => {
    const identity = await loadIdentity(defaultConfig);
    const projectId = `import-open-${crypto.randomUUID()}`;
    const paragraphs = [
      { id: "scene-1", type: "scene-heading" as const, text: "EXT. FIELD - DAY" },
      { id: "action-1", type: "action" as const, text: "Wind." },
    ];

    const project = await LocalProject.open(
      identity,
      defaultConfig,
      projectId,
      "Pilot",
      paragraphs,
    );
    try {
      const snapshot = project.snapshot();
      expect(snapshot.title).toBe("Pilot");
      expect(snapshot.paragraphs.map(({ text }) => text)).toEqual(["EXT. FIELD - DAY", "Wind."]);
      expect(snapshot.operations.map(({ payload }) => payload.kind)).toEqual(["import"]);
    } finally {
      project.destroy();
    }
  });
});
