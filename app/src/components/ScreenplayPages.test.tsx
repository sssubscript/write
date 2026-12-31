import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ScreenplayParagraph } from "../lib/fdx";
import { ScreenplayPages } from "./ScreenplayPages";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

const editing = {
  handleScreenplayKey: vi.fn(),
  handleScreenplayInput: vi.fn(),
  guardNativeEdit: vi.fn(),
  copyFormattedSelection: vi.fn(),
  pastePlainOrScreenplayText: vi.fn(),
  cutFormattedSelection: vi.fn(),
  insertElement: vi.fn().mockResolvedValue(undefined),
};

const renderPages = (paragraphs: ScreenplayParagraph[]) => {
  act(() =>
    root.render(
      <ScreenplayPages
        pages={[paragraphs]}
        pageWrap={createRef<HTMLDivElement>()}
        singlePageMode={false}
        context={{
          project: null,
          mode: "write",
          isHistoryPreview: false,
          showAnnotations: false,
          annotations: [],
          liveParagraphs: paragraphs,
          presences: [],
          activeParagraphId: null,
          setActiveParagraphId: () => {},
          selectText: () => {},
        }}
        editing={editing}
        onMouseUp={() => {}}
      />,
    ),
  );
};

const speechIds = (speech: Element) =>
  [...speech.querySelectorAll<HTMLElement>(".paragraph")].map(
    (element) => element.dataset.paragraphId,
  );

describe("ScreenplayPages dual dialogue", () => {
  it("renders a dual-dialogue pair as two side-by-side speeches between ordinary paragraphs", () => {
    renderPages([
      { id: "a1", type: "action", text: "They argue." },
      { id: "c1", type: "character", text: "ALEX" },
      { id: "p1", type: "parenthetical", text: "(loud)" },
      { id: "d1", type: "dialogue", text: "No." },
      { id: "c2", type: "character", text: "SAM", dual: true },
      { id: "d2", type: "dialogue", text: "Yes." },
      { id: "a2", type: "action", text: "Silence." },
    ]);

    const blocks = container.querySelectorAll(".dual-dialogue");
    expect(blocks).toHaveLength(1);
    const speeches = blocks[0].querySelectorAll(":scope > .dual-dialogue__speech");
    expect([...speeches].map(speechIds)).toEqual([
      ["c1", "p1", "d1"],
      ["c2", "d2"],
    ]);
    expect(speeches[0].textContent).toContain("ALEX");
    expect(speeches[1].textContent).toContain("SAM");

    const pageText = container.querySelector(".screenplay-page-text");
    const topLevelIds = [...(pageText?.children ?? [])].map((element) =>
      element.classList.contains("dual-dialogue")
        ? "dual"
        : (element as HTMLElement).dataset.paragraphId,
    );
    expect(topLevelIds).toEqual(["a1", "dual", "a2"]);
  });
});
