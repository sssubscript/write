import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ScreenplayParagraph } from "../lib/fdx";
import { paginateScreenplay } from "../lib/pagination";

const measureParagraphHeights = (pageWrap: HTMLElement | null) => {
  const heights: Record<string, number> = {};
  pageWrap?.querySelectorAll<HTMLElement>(".paragraph[data-paragraph-id]").forEach((element) => {
    const style = getComputedStyle(element);
    // Phones make room above the caret paragraph for its element-type select; that room is not
    // printed, so leave it out of the paragraph's height.
    heights[element.dataset.paragraphId || ""] =
      element.getBoundingClientRect().height -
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

  useLayoutEffect(() => {
    const next = measureParagraphHeights(pageWrap.current);
    if (heightsChanged(paragraphHeights, next)) setParagraphHeights(next);
  }, [pages, paragraphHeights]);

  return { pages, pageWrap };
}
