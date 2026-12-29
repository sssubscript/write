// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { measureParagraphHeights } from "./usePages";

/** Builds a page wrap holding one paragraph that renders `rendered` px tall under `zoom`. */
function pageWithParagraph(rendered: number, zoom: { css?: number; width?: [number, number] }) {
  const wrap = document.createElement("div");
  const paragraph = document.createElement("div");
  paragraph.className = "paragraph";
  paragraph.dataset.paragraphId = "p1";
  paragraph.style.margin = "12px 0 6px";
  paragraph.style.paddingTop = "0px";
  const [renderedWidth, layoutWidth] = zoom.width ?? [0, 0];
  paragraph.getBoundingClientRect = () => ({ height: rendered, width: renderedWidth }) as DOMRect;
  Object.defineProperty(paragraph, "offsetWidth", { value: layoutWidth });
  if (zoom.css) Object.defineProperty(paragraph, "currentCSSZoom", { value: zoom.css });
  wrap.append(paragraph);
  document.body.append(wrap);
  return wrap;
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("measureParagraphHeights", () => {
  it("measures unzoomed paragraphs as rendered", () => {
    expect(measureParagraphHeights(pageWithParagraph(40, { css: 1 }))).toEqual({ p1: 58 });
  });

  it("undoes CSS zoom so page breaks do not depend on window width (#429)", () => {
    expect(measureParagraphHeights(pageWithParagraph(32, { css: 0.8 }))).toEqual({ p1: 58 });
  });

  it("falls back to the rendered-to-layout width ratio without currentCSSZoom", () => {
    expect(measureParagraphHeights(pageWithParagraph(32, { width: [400, 500] }))).toEqual({
      p1: 58,
    });
  });

  it("treats an unmeasurable width as unzoomed", () => {
    expect(measureParagraphHeights(pageWithParagraph(40, {}))).toEqual({ p1: 58 });
  });

  it("returns no heights without a page wrap", () => {
    expect(measureParagraphHeights(null)).toEqual({});
  });
});
