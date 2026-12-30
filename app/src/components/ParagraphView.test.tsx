import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ScreenplayParagraph } from "../lib/fdx";
import type { LocalProject } from "../lib/project";
import { ParagraphView, type ParagraphViewContext, paragraphRevisionSet } from "./ParagraphView";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const paragraph: ScreenplayParagraph = { id: "p1", type: "action", text: "" };

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

// Holds the active paragraph in state, as the editor does, so focus and blur re-render the view.
function Harness({
  project,
  onActiveChange,
}: {
  project: LocalProject | null;
  onActiveChange: (paragraphId: string | null) => void;
}) {
  const [activeParagraphId, setActive] = useState<string | null>(null);
  const context: ParagraphViewContext = {
    project,
    mode: "write",
    isHistoryPreview: false,
    showAnnotations: false,
    annotations: [],
    liveParagraphs: [paragraph],
    presences: [],
    activeParagraphId,
    hoveredParagraphId: null,
    setActiveParagraphId: (paragraphId) => {
      onActiveChange(paragraphId);
      setActive(paragraphId);
    },
    selectText: () => {},
  };
  return <ParagraphView paragraph={paragraph} context={context} />;
}

const renderEditor = (project: LocalProject | null) => {
  const onActiveChange = vi.fn();
  act(() => root.render(<Harness project={project} onActiveChange={onActiveChange} />));
  const editor = container.querySelector<HTMLDivElement>(".paragraph-editor");
  const wrapper = container.querySelector<HTMLDivElement>(".paragraph");
  if (!editor || !wrapper) throw new Error("paragraph editor not rendered");
  return { editor, wrapper, onActiveChange };
};

describe("ParagraphView editor focus", () => {
  it("marks the paragraph active on focus and commits it on blur", () => {
    const commitParagraph = vi.fn().mockResolvedValue(undefined);
    const project = { commitParagraph } as unknown as LocalProject;
    const { editor, wrapper, onActiveChange } = renderEditor(project);
    expect(wrapper.classList.contains("is-active")).toBe(false);
    expect(editor.dataset.placeholder).toBe("");

    act(() => editor.focus());
    expect(onActiveChange).toHaveBeenLastCalledWith("p1");
    expect(wrapper.classList.contains("is-active")).toBe(true);
    expect(editor.dataset.placeholder).toBe("Describe what happens…");
    expect(commitParagraph).not.toHaveBeenCalled();

    act(() => editor.blur());
    expect(onActiveChange).toHaveBeenLastCalledWith(null);
    expect(wrapper.classList.contains("is-active")).toBe(false);
    expect(editor.dataset.placeholder).toBe("");
    expect(commitParagraph).toHaveBeenCalledExactlyOnceWith("p1");
  });

  it("clears the active paragraph on blur when there is no project", () => {
    const { editor, wrapper, onActiveChange } = renderEditor(null);

    act(() => editor.focus());
    expect(wrapper.classList.contains("is-active")).toBe(true);

    act(() => editor.blur());
    expect(onActiveChange).toHaveBeenLastCalledWith(null);
    expect(wrapper.classList.contains("is-active")).toBe(false);
  });
});

describe("ParagraphView scene numbers", () => {
  const context = (): ParagraphViewContext => ({
    project: null,
    mode: "write",
    isHistoryPreview: false,
    showAnnotations: false,
    annotations: [],
    liveParagraphs: [],
    presences: [],
    activeParagraphId: null,
    hoveredParagraphId: null,
    setActiveParagraphId: () => {},
    selectText: () => {},
  });
  const numbers = (shown: ScreenplayParagraph) => {
    act(() => root.render(<ParagraphView paragraph={shown} context={context()} />));
    return Array.from(container.querySelectorAll(".scene-number")).map((node) => ({
      side: node.classList.contains("scene-number--left") ? "left" : "right",
      text: node.textContent,
      editable: node.getAttribute("contenteditable"),
    }));
  };

  it("prints a numbered scene heading's number in both margins, outside the editable text", () => {
    const heading: ScreenplayParagraph = {
      id: "s1",
      type: "scene-heading",
      text: "INT. STATION - NIGHT",
      sceneNumber: "12A",
    };
    expect(numbers(heading)).toEqual([
      { side: "left", text: "12A", editable: "false" },
      { side: "right", text: "12A", editable: "false" },
    ]);
    expect(container.querySelector(".paragraph-editor")?.textContent).toBe("INT. STATION - NIGHT");
  });

  it("prints no number for unnumbered headings or other elements", () => {
    expect(numbers({ id: "s2", type: "scene-heading", text: "INT. NEW - DAY" })).toEqual([]);
    expect(numbers({ id: "a1", type: "action", text: "Moves.", sceneNumber: "3" })).toEqual([]);
  });
});

describe("ParagraphView revision marks", () => {
  const revisionSets = {
    activeSet: "2",
    sets: [
      { id: "1", name: "Pink Rev.", mark: "*", color: "Pink", style: "" },
      { id: "2", name: "Blue Rev.", mark: "#", color: "Blue", style: "" },
    ],
  };
  const revised: ScreenplayParagraph = {
    id: "r1",
    type: "dialogue",
    text: "Pink blue.",
    revisions: [
      { start: 0, end: 5, revision: "2" },
      { start: 5, end: 10, revision: "1" },
    ],
  };
  const context = (sets: ParagraphViewContext["revisionSets"]): ParagraphViewContext => ({
    project: null,
    mode: "write",
    isHistoryPreview: false,
    showAnnotations: false,
    annotations: [],
    liveParagraphs: [revised],
    revisionSets: sets,
    presences: [],
    activeParagraphId: null,
    hoveredParagraphId: null,
    setActiveParagraphId: () => {},
    selectText: () => {},
  });

  it("marks a revised paragraph with its latest revision set's mark", () => {
    act(() => root.render(<ParagraphView paragraph={revised} context={context(revisionSets)} />));
    const mark = container.querySelector<HTMLElement>(".revision-mark");
    expect(mark?.textContent).toBe("#");
    expect(mark?.title).toBe("Blue Rev.");
    expect(container.querySelector(".paragraph-editor")?.textContent).toBe("Pink blue.");
  });

  it("marks revised text with an asterisk when its set is unknown, and plain text not at all", () => {
    expect(paragraphRevisionSet(revised, null)?.mark).toBe("*");
    expect(paragraphRevisionSet(paragraph, revisionSets)).toBeNull();
    act(() => root.render(<ParagraphView paragraph={paragraph} context={context(revisionSets)} />));
    expect(container.querySelector(".revision-mark")).toBeNull();
  });
});
