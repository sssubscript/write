import { afterEach, describe, expect, it, vi } from "vitest";
import { extendAnnotationSelection } from "./annotation_keyboard";

type Modify = (alter: string, direction: string, granularity: string) => void;

function setup(withParagraph = true) {
  document.body.innerHTML = `<div class="page-wrap">${
    withParagraph
      ? '<div class="annotation-selectable" data-paragraph-id="p1">Maria walks.</div>'
      : ""
  }</div><p id="outside">Elsewhere</p>`;
  const modify = vi.fn<Modify>();
  const selection = window.getSelection() as Selection & { modify?: Modify };
  selection.modify = modify;
  const wrap = document.querySelector<HTMLElement>(".page-wrap") as HTMLElement;
  return { modify, selection, wrap };
}

const keyEvent = (wrap: HTMLElement, key: string, init: Partial<KeyboardEvent> = {}) => {
  const preventDefault = vi.fn();
  const event = {
    key,
    shiftKey: true,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    currentTarget: wrap,
    preventDefault,
    ...init,
  } as unknown as React.KeyboardEvent<HTMLElement>;
  return { event, preventDefault };
};

describe("extendAnnotationSelection", () => {
  afterEach(() => {
    delete (window.getSelection() as Selection & { modify?: Modify }).modify;
    document.body.innerHTML = "";
  });

  it("extends a selection inside the script by character, word, line and line boundary", () => {
    const { modify, selection, wrap } = setup();
    selection.collapse(wrap.querySelector(".annotation-selectable")?.firstChild as Node, 2);
    const cases: [string, Partial<KeyboardEvent>, string, string][] = [
      ["ArrowRight", {}, "forward", "character"],
      ["ArrowLeft", { ctrlKey: true }, "backward", "word"],
      ["ArrowRight", { altKey: true }, "forward", "word"],
      ["ArrowDown", { ctrlKey: true }, "forward", "line"],
      ["ArrowUp", {}, "backward", "line"],
      ["End", {}, "forward", "lineboundary"],
      ["Home", {}, "backward", "lineboundary"],
    ];
    for (const [key, init, direction, granularity] of cases) {
      const { event, preventDefault } = keyEvent(wrap, key, init);
      expect(extendAnnotationSelection(event)).toBe(true);
      expect(modify).toHaveBeenLastCalledWith("extend", direction, granularity);
      expect(preventDefault).toHaveBeenCalled();
    }
    expect(selection.anchorOffset).toBe(2);
  });

  it("starts at the first paragraph when the selection is outside the script", () => {
    const { modify, selection, wrap } = setup();
    selection.collapse(document.getElementById("outside") as Node, 0);
    expect(extendAnnotationSelection(keyEvent(wrap, "End").event)).toBe(true);
    expect(selection.anchorNode).toBe(wrap.querySelector(".annotation-selectable"));
    expect(selection.anchorOffset).toBe(0);
    expect(modify).toHaveBeenCalledWith("extend", "forward", "lineboundary");
  });

  it("leaves other keys, unshifted keys and Cmd shortcuts to the browser", () => {
    const { modify, wrap } = setup();
    for (const [key, init] of [
      ["a", {}],
      ["ArrowRight", { shiftKey: false }],
      ["ArrowRight", { metaKey: true }],
    ] as const) {
      const { event, preventDefault } = keyEvent(wrap, key, init);
      expect(extendAnnotationSelection(event)).toBe(false);
      expect(preventDefault).not.toHaveBeenCalled();
    }
    expect(modify).not.toHaveBeenCalled();
  });

  it("does nothing without Selection.modify or a paragraph to start in", () => {
    const { modify, wrap } = setup(false);
    expect(extendAnnotationSelection(keyEvent(wrap, "End").event)).toBe(false);
    expect(modify).not.toHaveBeenCalled();
    delete (window.getSelection() as Selection & { modify?: Modify }).modify;
    expect(extendAnnotationSelection(keyEvent(wrap, "End").event)).toBe(false);
  });
});
