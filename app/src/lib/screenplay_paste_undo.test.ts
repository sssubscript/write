import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultConfig } from "./config";
import { loadIdentity } from "./identity";
import { LocalProject } from "./project";
import { formatScreenplayClipboardHtml } from "./screenplay_clipboard";
import { pasteClipboard } from "./screenplay_editing";

const opened: LocalProject[] = [];

const openProject = async () => {
  const identity = await loadIdentity(defaultConfig);
  const project = await LocalProject.open(identity, defaultConfig, {
    projectId: `paste-undo-${crypto.randomUUID()}`,
    initialParagraphs: [{ id: "start", type: "action", text: "Start." }],
  });
  opened.push(project);
  return project;
};

// Renders the paragraph being pasted into, with the caret at its end.
const renderParagraph = (id: string, text: string) => {
  const element = document.createElement("div");
  element.className = "paragraph-editor";
  element.dataset.paragraphId = id;
  element.contentEditable = "true";
  element.textContent = text;
  document.body.append(element);
  const range = document.createRange();
  range.setStart(element.firstChild!, text.length);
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

const shown = (project: LocalProject) =>
  project.snapshot().paragraphs.map(({ type, text }) => `${type}:${text}`);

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

describe("pasting several of Write's elements", () => {
  it("undoes and redoes the whole paste in one step (#327)", async () => {
    const project = await openProject();
    const restored: unknown[] = [];
    project.trackHistoryCaret({
      current: () => ({ paragraphId: "start", offset: 6 }),
      restore: (caret) => restored.push(caret),
    });
    const html = formatScreenplayClipboardHtml([
      { type: "character", text: "MARA" },
      { type: "dialogue", text: "Hi." },
      { type: "action", text: "She goes." },
    ]);

    await paste(project, renderParagraph("start", "Start."), html);
    await project.flushPendingEdits();
    const pasted = ["action:Start.", "character:MARA", "dialogue:Hi.", "action:She goes."];
    expect(shown(project)).toEqual(pasted);

    expect(project.undo()).toBe(true);
    expect(shown(project)).toEqual(["action:Start."]);
    expect(restored.at(-1)).toEqual({ paragraphId: "start", offset: 6 });
    expect(project.snapshot().canUndo).toBe(false);

    expect(project.redo()).toBe(true);
    expect(shown(project)).toEqual(pasted);
    expect(project.snapshot().canRedo).toBe(false);
  });

  it("keeps the next edit after a paste as a step of its own", async () => {
    const project = await openProject();
    const html = formatScreenplayClipboardHtml([
      { type: "character", text: "MARA" },
      { type: "dialogue", text: "Hi." },
    ]);

    await paste(project, renderParagraph("start", "Start."), html);
    await project.flushPendingEdits();
    const [, , dialogue] = project.snapshot().paragraphs;
    project.updateParagraph(dialogue.id, "Hi there.");
    await project.flushPendingEdits();

    expect(project.undo()).toBe(true);
    expect(shown(project)).toEqual(["action:Start.", "character:MARA", "dialogue:Hi."]);
    expect(project.undo()).toBe(true);
    expect(shown(project)).toEqual(["action:Start."]);
  });
});
