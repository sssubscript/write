import { describe, expect, it } from "vitest";
import { defaultConfig } from "./config";
import { parseFdx, serializeFdx } from "./fdx";
import { loadIdentity } from "./identity";
import { LocalProject } from "./project";

describe("LocalProject.open", () => {
  it("creates a single blank document when an empty project is opened twice concurrently", async () => {
    const identity = await loadIdentity(defaultConfig);
    const projectId = `concurrent-open-${crypto.randomUUID()}`;

    const opened = await Promise.all([
      LocalProject.open(identity, defaultConfig, { projectId }),
      LocalProject.open(identity, defaultConfig, { projectId }),
    ]);
    for (const project of opened) project.destroy();

    const reopened = await LocalProject.open(identity, defaultConfig, { projectId });
    try {
      expect(reopened.snapshot().paragraphs).toHaveLength(1);
    } finally {
      reopened.destroy();
    }
  });

  it("leaves an empty project empty when it joins a share room", async () => {
    const identity = await loadIdentity(defaultConfig);
    const project = await LocalProject.open(identity, defaultConfig, {
      projectId: `joining-open-${crypto.randomUUID()}`,
      seedEmpty: false,
    });
    try {
      expect(project.doc.getArray("paragraphs").length).toBe(0);
      expect(project.doc.getMap("meta").size).toBe(0);
    } finally {
      project.destroy();
    }
  });

  it("opens an empty project with initial paragraphs as an import", async () => {
    const identity = await loadIdentity(defaultConfig);
    const projectId = `import-open-${crypto.randomUUID()}`;
    const paragraphs = [
      { id: "scene-1", type: "scene-heading" as const, text: "EXT. FIELD - DAY" },
      { id: "action-1", type: "action" as const, text: "Wind." },
    ];

    const project = await LocalProject.open(identity, defaultConfig, {
      projectId,
      initialTitle: "Pilot",
      initialParagraphs: paragraphs,
    });
    try {
      const snapshot = project.snapshot();
      expect(snapshot.title).toBe("Pilot");
      expect(snapshot.paragraphs.map(({ text }) => text)).toEqual(["EXT. FIELD - DAY", "Wind."]);
      expect(snapshot.operations.map(({ payload }) => payload.kind)).toEqual(["import"]);
      expect(snapshot.titlePage).toEqual([]);
    } finally {
      project.destroy();
    }
  });

  it("keeps an imported title page until a new document replaces it", async () => {
    const identity = await loadIdentity(defaultConfig);
    const titlePage = [{ text: "by", alignment: "Center" }, { text: "Ana" }];
    const project = await LocalProject.open(identity, defaultConfig, {
      projectId: `import-title-page-${crypto.randomUUID()}`,
      initialTitle: "Pilot",
      initialParagraphs: [{ id: "action-1", type: "action", text: "Wind." }],
      initialTitlePage: titlePage,
    });
    try {
      expect(project.snapshot().titlePage).toEqual(titlePage);
      await project.replaceDocument("Second", [{ id: "action-2", type: "action", text: "Rain." }]);
      expect(project.snapshot().titlePage).toEqual([]);
      await project.replaceDocument(
        "Third",
        [{ id: "a", type: "action", text: "Hail." }],
        "import",
        { titlePage },
      );
      project.createDocument("Blank");
      expect(project.snapshot().titlePage).toEqual([]);
    } finally {
      project.destroy();
    }
  });

  it("opens an imported script with its notes as signed comments (#457)", async () => {
    const identity = await loadIdentity(defaultConfig);
    const project = await LocalProject.open(identity, defaultConfig, {
      projectId: `import-notes-${crypto.randomUUID()}`,
      initialParagraphs: [{ id: "action-1", type: "action" as const, text: "She waits." }],
      initialNotes: [
        { paragraphId: "action-1", start: 4, end: 9, quote: "waits", body: "Cut this line?" },
      ],
    });
    try {
      const snapshot = project.snapshot();
      expect(snapshot.annotations.map(({ payload, author }) => ({ ...payload, author }))).toEqual([
        expect.objectContaining({
          paragraphId: "action-1",
          kind: "comment",
          start: 4,
          end: 9,
          quote: "waits",
          body: "Cut this line?",
          author: expect.objectContaining({ id: identity.id }),
        }),
      ]);
      expect(snapshot.operations.map(({ payload }) => payload.kind)).toEqual([
        "import",
        "annotate",
      ]);
      expect(await project.audit()).toEqual(expect.objectContaining({ failed: 0 }));
    } finally {
      project.destroy();
    }
  });
});

describe("LocalProject revision sets", () => {
  it("keeps an imported script's revision sets and revised runs through edits and reopening", async () => {
    const identity = await loadIdentity(defaultConfig);
    const projectId = `import-revisions-${crypto.randomUUID()}`;
    const revisions = {
      activeSet: "2",
      sets: [{ id: "2", name: "Blue Rev.", mark: "*", color: "Blue", style: "" }],
    };
    const project = await LocalProject.open(identity, defaultConfig, {
      projectId,
      initialTitle: "Pilot",
      initialParagraphs: [
        {
          id: "line",
          type: "dialogue",
          text: "I changed my mind.",
          revisions: [{ start: 2, end: 9, revision: "2" }],
        },
        { id: "plain", type: "action", text: "Wind." },
      ],
      initialRevisions: revisions,
    });
    try {
      project.updateParagraph("line", "Now I changed my mind.");
      const snapshot = project.snapshot();
      expect(snapshot.revisions).toEqual(revisions);
      expect(snapshot.paragraphs).toEqual([
        {
          id: "line",
          type: "dialogue",
          text: "Now I changed my mind.",
          revisions: [{ start: 6, end: 13, revision: "2" }],
        },
        { id: "plain", type: "action", text: "Wind." },
      ]);
    } finally {
      project.destroy();
    }
    const reopened = await LocalProject.open(identity, defaultConfig, { projectId });
    try {
      expect(reopened.snapshot().revisions).toEqual(revisions);
      expect(reopened.snapshot().paragraphs[0].revisions).toEqual([
        { start: 6, end: 13, revision: "2" },
      ]);
      reopened.createDocument("Fresh");
      expect(reopened.snapshot().revisions).toBeNull();
    } finally {
      reopened.destroy();
    }
  });
});

describe("LocalProject deleted revision text", () => {
  it("keeps an imported script's deleted runs anchored through edits and reopening", async () => {
    const identity = await loadIdentity(defaultConfig);
    const projectId = `import-deletions-${crypto.randomUUID()}`;
    const project = await LocalProject.open(identity, defaultConfig, {
      projectId,
      initialTitle: "Pilot",
      initialParagraphs: [
        {
          id: "line",
          type: "dialogue",
          text: "I changed my mind.",
          deletions: [
            { at: 2, text: "really ", revision: "1" },
            { at: 18, text: "never", revision: "2" },
          ],
        },
        { id: "plain", type: "action", text: "Wind." },
      ],
    });
    try {
      expect(project.snapshot().paragraphs[0].deletions).toEqual([
        { at: 2, text: "really ", revision: "1" },
        { at: 18, text: "never", revision: "2" },
      ]);
      project.updateParagraph("line", "Now I changed my mind.");
      expect(project.snapshot().paragraphs).toEqual([
        {
          id: "line",
          type: "dialogue",
          text: "Now I changed my mind.",
          deletions: [
            { at: 6, text: "really ", revision: "1" },
            { at: 22, text: "never", revision: "2" },
          ],
        },
        { id: "plain", type: "action", text: "Wind." },
      ]);
      project.updateParagraph("line", "Now I my mind.");
      expect(project.snapshot().paragraphs[0].deletions).toEqual([
        { at: 6, text: "really ", revision: "1" },
        { at: 14, text: "never", revision: "2" },
      ]);
    } finally {
      project.destroy();
    }
    const reopened = await LocalProject.open(identity, defaultConfig, { projectId });
    try {
      expect(reopened.snapshot().paragraphs[0].deletions).toEqual([
        { at: 6, text: "really ", revision: "1" },
        { at: 14, text: "never", revision: "2" },
      ]);
      reopened.createDocument("Fresh");
      expect(reopened.snapshot().paragraphs[0].deletions).toBeUndefined();
    } finally {
      reopened.destroy();
    }
  });
});

describe("LocalProject.deleteParagraph", () => {
  const paragraphs = [
    { id: "scene-1", type: "scene-heading" as const, text: "INT. KITCHEN - NIGHT" },
    { id: "action-1", type: "action" as const, text: "Mara pours coffee into a chipped mug." },
    { id: "dialogue-1", type: "dialogue" as const, text: "We need to talk." },
  ];

  async function annotate(project: LocalProject, paragraphId: string, quote: string) {
    const text = paragraphs.find(({ id }) => id === paragraphId)!.text;
    const start = text.indexOf(quote);
    await project.addAnnotation({
      paragraphId,
      kind: "comment",
      start,
      end: start + quote.length,
      quote,
      body: `About ${quote}`,
    });
  }

  it("removes the deleted paragraph's notes and keeps the rest, across a reopen", async () => {
    const identity = await loadIdentity(defaultConfig);
    const projectId = `delete-paragraph-notes-${crypto.randomUUID()}`;
    const project = await LocalProject.open(identity, defaultConfig, {
      projectId,
      initialTitle: "Pilot",
      initialParagraphs: paragraphs,
    });
    await annotate(project, "dialogue-1", "We need");
    await annotate(project, "action-1", "coffee");

    await project.deleteParagraph("dialogue-1");

    const quotes = (snapshot: ReturnType<LocalProject["snapshot"]>) =>
      snapshot.annotations.map(({ payload }) => payload.quote);
    expect(project.snapshot().paragraphs.map(({ id }) => id)).toEqual(["scene-1", "action-1"]);
    expect(quotes(project.snapshot())).toEqual(["coffee"]);
    await project.persistence.whenSynced;
    project.destroy();

    const reopened = await LocalProject.open(identity, defaultConfig, { projectId });
    try {
      expect(quotes(reopened.snapshot())).toEqual(["coffee"]);
    } finally {
      reopened.destroy();
    }
  });

  it("restores the paragraph's notes when the deletion is undone", async () => {
    const identity = await loadIdentity(defaultConfig);
    const projectId = `undo-delete-paragraph-notes-${crypto.randomUUID()}`;
    const project = await LocalProject.open(identity, defaultConfig, {
      projectId,
      initialTitle: "Pilot",
      initialParagraphs: paragraphs,
    });
    try {
      await annotate(project, "dialogue-1", "We need");
      // Let the annotation settle into its own undo step before deleting.
      await new Promise((resolve) => setTimeout(resolve, 600));

      await project.deleteParagraph("dialogue-1");
      expect(project.snapshot().annotations).toHaveLength(0);

      expect(project.undo()).toBe(true);
      const snapshot = project.snapshot();
      expect(snapshot.paragraphs.map(({ id }) => id)).toContain("dialogue-1");
      expect(snapshot.annotations.map(({ payload }) => payload.quote)).toEqual(["We need"]);
    } finally {
      project.destroy();
    }
  });
});

describe("LocalProject scene numbers", () => {
  it("keeps imported scene numbers across a reopen, new scenes, and export", async () => {
    const identity = await loadIdentity(defaultConfig);
    const projectId = `scene-numbers-${crypto.randomUUID()}`;
    const imported = parseFdx(`<FinalDraft DocumentType="Script" Version="5"><Content>
<Paragraph Number="12" Type="Scene Heading"><Text>INT. DEPOT - DAY</Text></Paragraph>
<Paragraph Type="Action"><Text>Trains idle.</Text></Paragraph>
<Paragraph Number="12A" Type="Scene Heading"><Text>INT. STATION - NIGHT</Text></Paragraph>
</Content></FinalDraft>`);
    const project = await LocalProject.open(identity, defaultConfig, {
      projectId,
      initialParagraphs: imported,
    });
    try {
      await project.insertParagraph(imported[1].id, "scene-heading");
    } finally {
      project.destroy();
    }

    const reopened = await LocalProject.open(identity, defaultConfig, { projectId });
    try {
      const paragraphs = reopened.snapshot().paragraphs;
      expect(paragraphs.map(({ type, sceneNumber }) => ({ type, sceneNumber }))).toEqual([
        { type: "scene-heading", sceneNumber: "12" },
        { type: "action", sceneNumber: undefined },
        { type: "scene-heading", sceneNumber: undefined },
        { type: "scene-heading", sceneNumber: "12A" },
      ]);
      const exported = parseFdx(serializeFdx(paragraphs));
      expect(exported.map(({ sceneNumber }) => sceneNumber)).toEqual([
        "12",
        undefined,
        undefined,
        "12A",
      ]);
    } finally {
      reopened.destroy();
    }
  });
});
