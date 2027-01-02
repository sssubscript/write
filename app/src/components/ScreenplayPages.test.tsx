import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ScreenplayParagraph } from "../lib/fdx";
import { paragraphAtPointer, ScreenplayPages } from "./ScreenplayPages";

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

describe("paragraphAtPointer", () => {
  /** A paragraph element that reports the given bounds. */
  const paragraphAt = (id: string, left: number, top: number, right: number, bottom: number) => {
    const element = document.createElement("div");
    element.className = "paragraph";
    element.dataset.paragraphId = id;
    element.getBoundingClientRect = () =>
      ({ left, top, right, bottom, width: right - left, height: bottom - top }) as DOMRect;
    container.append(element);
    return element;
  };

  it("picks the paragraph nearest the pointer on its row, not the first one (#505)", () => {
    const above = paragraphAt("above", 100, 0, 700, 20);
    paragraphAt("left", 100, 30, 380, 50);
    paragraphAt("right", 420, 30, 700, 70);
    const at = (x: number, y: number) => paragraphAtPointer(container, x, y)?.dataset.paragraphId;

    expect(at(500, 40)).toBe("right");
    expect(at(200, 40)).toBe("left");
    // The left gutter goes to the left speech, the right margin to the right speech.
    expect(at(20, 40)).toBe("left");
    expect(at(760, 40)).toBe("right");
    // Below the left speech, only the right speech is on the row.
    expect(at(20, 60)).toBe("right");
    expect(at(20, 10)).toBe(above.dataset.paragraphId);
    expect(at(20, 25)).toBeUndefined();
  });
});
