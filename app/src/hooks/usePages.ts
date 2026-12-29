import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { placeCaret } from "../lib/caret";
import { editorCursor } from "../lib/caret_geometry";
import type { ScreenplayParagraph } from "../lib/fdx";
import { paginateScreenplay } from "../lib/pagination";

/**
 * Returns the CSS zoom applied to `element`, so its rendered size can be turned back into layout
 * pixels. Narrow windows draw pages with `zoom` (#429).
 */
const effectiveZoom = (element: HTMLElement) => {
  const zoom = (element as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom;
  if (zoom) return zoom;
  const width = element.offsetWidth;
  return (width && element.getBoundingClientRect().width / width) || 1;
};

/**
 * Measures each rendered paragraph's printed height in unzoomed layout pixels, the units of the
 * page height and of computed margins, so page breaks do not depend on window width.
 */
export const measureParagraphHeights = (pageWrap: HTMLElement | null) => {
  const heights: Record<string, number> = {};
  pageWrap?.querySelectorAll<HTMLElement>(".paragraph[data-paragraph-id]").forEach((element) => {
    const style = getComputedStyle(element);
    // Phones make room above the caret paragraph for its element-type select; that room is not
    // printed, so leave it out of the paragraph's height.
    heights[element.dataset.paragraphId || ""] =
      element.getBoundingClientRect().height / effectiveZoom(element) -
      Number.parseFloat(style.paddingTop) +
      Number.parseFloat(style.marginTop) +
      Number.parseFloat(style.marginBottom);
  });
  return heights;
};

const heightsChanged = (previous: Record<string, number>, next: Record<string, number>) =>
  Object.keys(next).some((id) => Math.abs((previous[id] || 0) - next[id]) > 1);

/** Splits the screenplay into printed-size pages, re-measuring rendered paragraph heights. */
export function usePages(paragraphs: ScreenplayParagraph[], singlePageMode: boolean) {
  const pageWrap = useRef<HTMLDivElement>(null);
  const [paragraphHeights, setParagraphHeights] = useState<Record<string, number>>({});
  const pages = useMemo(
    () => (singlePageMode ? [paragraphs] : paginateScreenplay(paragraphs, paragraphHeights)),
    [paragraphHeights, singlePageMode, paragraphs],
  );

  // A new layout remounts the pages, which drops the caret out of a paragraph that moved to
  // another page (#340). Note where it was while the old layout is still in the DOM, and put it
  // back at the same text offsets once the new layout is committed.
  const caretBeforeLayout = useRef<ReturnType<typeof editorCursor>>(null);
  const laidOutPages = useRef(pages);
  if (laidOutPages.current !== pages) {
    laidOutPages.current = pages;
    caretBeforeLayout.current = editorCursor();
  }

  useLayoutEffect(() => {
    const caret = caretBeforeLayout.current;
    caretBeforeLayout.current = null;
    // Undo, Redo, and new paragraphs place the caret themselves; restore only a lost one.
    if (!caret || editorCursor()) return;
    placeCaret(
      caret.paragraphId,
      Math.min(caret.anchor, caret.head),
      Math.max(caret.anchor, caret.head),
    );
  }, [pages]);

  useLayoutEffect(() => {
    const next = measureParagraphHeights(pageWrap.current);
    if (heightsChanged(paragraphHeights, next)) setParagraphHeights(next);
  }, [pages, paragraphHeights]);

  return { pages, pageWrap };
}
