import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { defaultConfig } from "./config";
import { loadIdentity } from "./identity";
import { LocalProject } from "./project";
import { readParagraph } from "./project_document";
import { orderedParagraphs } from "./project_paragraph_order";
import { formatScreenplayClipboardHtml } from "./screenplay_clipboard";
import { pasteClipboard } from "./screenplay_editing";

const opened: LocalProject[] = [];

const openProject = async () => {
  const identity = await loadIdentity(defaultConfig);
  const project = await LocalProject.open(identity, defaultConfig, {
    projectId: `paste-sync-${crypto.randomUUID()}`,
    initialParagraphs: [{ id: "start", type: "action", text: "Start." }],
  });
  opened.push(project);
  return project;
};

const readable = (doc: Y.Doc) =>
  orderedParagraphs(doc.getArray<Y.Map<unknown>>("paragraphs")).map((paragraph) => {
    const { type, text } = readParagraph(paragraph);
    return `${type}:${text}`;
  });

// A collaborator's copy of the project's document, with every distinct state of its paragraphs
// that the collaborator was sent.
const collaborator = (project: LocalProject) => {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(project.doc));
  const seen = [readable(doc)];
  project.doc.on("update", (update: Uint8Array) => {
    Y.applyUpdate(doc, update);
    const state = readable(doc);
    if (JSON.stringify(state) !== JSON.stringify(seen.at(-1))) seen.push(state);
  });
  return { doc, seen };
};

// Renders the paragraph being pasted into, with the caret at `offset`.
const renderParagraph = (id: string, text: string, offset = text.length) => {
  const element = document.createElement("div");
  element.className = "paragraph-editor";
  element.dataset.paragraphId = id;
  element.contentEditable = "true";
  element.textContent = text;
  document.body.append(element);
  const range = document.createRange();
  range.setStart(element.firstChild!, offset);
  window.getSelection()!.removeAllRanges();
  window.getSelection()!.addRange(range);
  return element;
};

const paste = (project: LocalProject, target: HTMLElement, html: string) =>
  pasteClipboard(
    {
      target,
      preventDefault: vi.fn(),
      clipboardData: { getData: (type: string) => (type === "text/html" ? html : "") },
    } as unknown as React.ClipboardEvent<HTMLDivElement>,
    {
      project,
      paragraphs: project.snapshot().paragraphs,
      pendingCaret: { current: null },
      focusParagraph: vi.fn(),
    },
  );

const elements = formatScreenplayClipboardHtml([
  { type: "character", text: "MARA" },
  { type: "dialogue", text: "Hi." },
  { type: "action", text: "She goes." },
]);

beforeEach(() => {
  // jsdom has no CSS.escape; the paragraph ids here need no escaping.
  vi.stubGlobal("CSS", { escape: (value: string) => value });
});

afterEach(() => {
  for (const project of opened.splice(0)) project.destroy();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  window.getSelection()!.removeAllRanges();
});

describe("syncing a paste of several of Write's elements (#336)", () => {
  it.each([
    {
      where: "at the end of an element",
      offset: 6,
      pasted: ["action:Start.", "character:MARA", "dialogue:Hi.", "action:She goes."],
    },
    {
      where: "inside an element",
      offset: 2,
      pasted: ["action:StMARA", "dialogue:Hi.", "action:She goes.art."],
    },
    {
      where: "at the start of an element",
      offset: 0,
      pasted: ["character:MARA", "dialogue:Hi.", "action:She goes.Start."],
    },
  ])("sends a paste $where to collaborators in one update", async ({ offset, pasted }) => {
    const project = await openProject();
    const remote = collaborator(project);

    await paste(project, renderParagraph("start", "Start.", offset), elements);
    await project.flushPendingEdits();

    expect(readable(project.doc)).toEqual(pasted);
    expect(remote.seen).toEqual([["action:Start."], pasted]);
    // The paste still undoes in one step, and the collaborator sees that in one update too.
    expect(project.undo()).toBe(true);
    expect(project.snapshot().canUndo).toBe(false);
    expect(remote.seen).toEqual([["action:Start."], pasted, ["action:Start."]]);
  });

  it("logs a signed operation for each change the paste made", async () => {
    const project = await openProject();
    const logged = () => project.doc.getArray("operations").length;
    const before = logged();

    await paste(project, renderParagraph("start", "Start.", 0), elements);
    await project.flushPendingEdits();

    // The first element's edit and type change, and an insert for each of the other two.
    expect(logged() - before).toBe(4);
  });
});
