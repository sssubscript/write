import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { defaultConfig } from "./config";
import type { ScreenplayParagraph } from "./fdx";
import { loadIdentity } from "./identity";
import { LocalProject } from "./project";
import { readParagraph } from "./project_document";
import { orderedParagraphs } from "./project_paragraph_order";
import { formatScreenplayClipboardHtml } from "./screenplay_clipboard";
import {
  cutScreenplaySelection,
  pasteClipboard,
  replaceAcrossParagraphs,
} from "./screenplay_editing";

const opened: LocalProject[] = [];

const openProject = async (
  initialParagraphs: ScreenplayParagraph[] = [{ id: "start", type: "action", text: "Start." }],
) => {
  const identity = await loadIdentity(defaultConfig);
  const project = await LocalProject.open(identity, defaultConfig, {
    projectId: `paste-sync-${crypto.randomUUID()}`,
    initialParagraphs,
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

const editingOf = (project: LocalProject) => ({
  project,
  paragraphs: project.snapshot().paragraphs,
  pendingCaret: { current: null },
  focusParagraph: vi.fn(),
});

const clipboardEvent = (target: HTMLElement, html = "") =>
  ({
    target,
    preventDefault: vi.fn(),
    clipboardData: {
      getData: (type: string) => (type === "text/html" ? html : ""),
      setData: vi.fn(),
    },
  }) as unknown as React.ClipboardEvent<HTMLDivElement>;

const paste = (project: LocalProject, target: HTMLElement, html: string) =>
  pasteClipboard(clipboardEvent(target, html), editingOf(project));

const threeParagraphs: ScreenplayParagraph[] = [
  { id: "one", type: "action", text: "First line." },
  { id: "two", type: "action", text: "Second line." },
  { id: "three", type: "action", text: "Third line." },
];
const beforeSelection = ["action:First line.", "action:Second line.", "action:Third line."];

// Renders the three paragraphs and selects from "line." in the first to "line." in the third.
const selectAcrossThree = () => {
  const [one, , three] = threeParagraphs.map(({ id, text }) => renderParagraph(id, text));
  const range = document.createRange();
  range.setStart(one.firstChild!, 6);
  range.setEnd(three.firstChild!, 6);
  window.getSelection()!.removeAllRanges();
  window.getSelection()!.addRange(range);
  return one;
};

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

describe("syncing a paste over a selection that spans paragraphs (#338)", () => {
  it("sends the joined selection and the paste to collaborators in one update", async () => {
    const project = await openProject(threeParagraphs);
    const remote = collaborator(project);
    const target = selectAcrossThree();

    await paste(project, target, elements);
    await project.flushPendingEdits();

    const pasted = ["action:First MARA", "dialogue:Hi.", "action:She goes.line."];
    expect(readable(project.doc)).toEqual(pasted);
    expect(remote.seen).toEqual([beforeSelection, pasted]);
    // One undo restores the selected paragraphs, which also reach the collaborator at once.
    expect(project.undo()).toBe(true);
    expect(project.snapshot().canUndo).toBe(false);
    expect(readable(project.doc)).toEqual(beforeSelection);
    expect(remote.seen).toEqual([beforeSelection, pasted, beforeSelection]);
  });

  it("sends typing over the selection in one update", async () => {
    const project = await openProject(threeParagraphs);
    const remote = collaborator(project);
    selectAcrossThree();

    await replaceAcrossParagraphs(editingOf(project), "x");
    await project.flushPendingEdits();

    expect(readable(project.doc)).toEqual(["action:First xline."]);
    expect(remote.seen).toEqual([beforeSelection, ["action:First xline."]]);
  });

  it("sends a cut of the selection in one update", async () => {
    const project = await openProject(threeParagraphs);
    const remote = collaborator(project);
    const target = selectAcrossThree();
    const event = clipboardEvent(target);

    cutScreenplaySelection(event, editingOf(project));
    await project.flushPendingEdits();

    expect(event.preventDefault).toHaveBeenCalled();
    expect(readable(project.doc)).toEqual(["action:First line."]);
    expect(remote.seen).toEqual([beforeSelection, ["action:First line."]]);
  });
});
