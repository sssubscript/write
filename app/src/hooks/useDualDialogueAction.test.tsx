import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DualDialogueAction } from "../components/Toolstrip";
import type { ScreenplayParagraph } from "../lib/fdx";
import type { LocalProject } from "../lib/project";
import { useDualDialogueAction } from "./useDualDialogueAction";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const paragraph = (
  id: string,
  type: ScreenplayParagraph["type"],
  dual?: boolean,
): ScreenplayParagraph => ({ id, type, text: id, ...(dual ? { dual } : {}) });

const speeches = (secondDual: boolean) => [
  paragraph("ada", "character"),
  paragraph("ada-line", "dialogue"),
  paragraph("lin", "character", secondDual),
  paragraph("lin-line", "dialogue"),
];

describe("useDualDialogueAction", () => {
  let container: HTMLDivElement;
  let root: Root;
  let action: DualDialogueAction;
  let setDualDialogue: ReturnType<typeof vi.fn>;
  let project: LocalProject;

  function Probe(props: {
    project: LocalProject | null;
    paragraphs: ScreenplayParagraph[];
    activeParagraphId: string | null;
  }) {
    action = useDualDialogueAction(props.project, props.paragraphs, props.activeParagraphId);
    return null;
  }

  const render = (
    current: LocalProject | null,
    paragraphs: ScreenplayParagraph[],
    activeParagraphId: string | null,
  ) =>
    act(() => {
      root.render(
        <Probe project={current} paragraphs={paragraphs} activeParagraphId={activeParagraphId} />,
      );
    });

  beforeEach(() => {
    container = document.createElement("div");
    root = createRoot(container);
    setDualDialogue = vi.fn(async () => {});
    project = { setDualDialogue } as unknown as LocalProject;
  });

  afterEach(() => {
    act(() => root.unmount());
  });

  it("pairs a speech with the one before it", () => {
    render(project, speeches(false), "lin-line");

    expect(action?.dual).toBe(false);
    action?.toggle();
    expect(setDualDialogue).toHaveBeenCalledWith("lin", true);
  });

  it("breaks an existing pair from either side", () => {
    render(project, speeches(true), "ada-line");

    expect(action?.dual).toBe(true);
    action?.toggle();
    expect(setDualDialogue).toHaveBeenCalledWith("lin", false);
  });

  it("offers nothing without a project", () => {
    render(null, speeches(false), "lin-line");

    expect(action).toBeNull();
  });

  it("offers nothing when the caret is in no pairable speech", () => {
    render(project, speeches(false), "ada-line");

    expect(action).toBeNull();
    expect(setDualDialogue).not.toHaveBeenCalled();
  });
});
