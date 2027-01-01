import type { ScreenplayParagraph } from "./fdx";

// "A", "B", … "Z", "AA", … for the pages that overflow a locked page.
const suffix = (index: number): string =>
  (index >= 26 ? suffix(Math.floor(index / 26) - 1) : "") + String.fromCharCode(65 + (index % 26));

const leadingNumber = (label: string) => Number.parseInt(label, 10) || 0;

/**
 * The printed page number of each page. Without locked pages they count from 1. A page that
 * starts at a locked page shows the number Final Draft locked; pages that overflow it before the
 * next locked page are A-pages (12A, 12B), and pages after the last locked page count on.
 */
export const pageNumbers = (pages: ScreenplayParagraph[][]) => {
  const lockedAt = pages.map((page) => page[0]?.lockedPage?.page);
  let lastLocked = -1;
  for (let index = lockedAt.length - 1; index >= 0 && lastLocked < 0; index -= 1)
    if (lockedAt[index]) lastLocked = index;

  const labels: string[] = [];
  let locked: string | null = null;
  let overflow = 0;
  lockedAt.forEach((page, index) => {
    if (page) {
      locked = page;
      overflow = 0;
      labels.push(page);
    } else if (locked !== null && index < lastLocked) {
      labels.push(`${locked}${suffix(overflow)}`);
      overflow += 1;
    } else {
      labels.push(String(leadingNumber(labels.at(-1) || "0") + 1));
    }
  });
  return labels;
};
