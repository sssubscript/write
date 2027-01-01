import type { LockedPage, ScreenplayParagraph } from "./fdx_types";
import { childrenNamed, escapeXml, xmlSafeText } from "./fdx_xml";

type LockedPagePosition = LockedPage & { position: number };

// <LockedPages> holds each locked page's number and where it starts, as a character position in
// the script: every paragraph's text followed by one separator character.
export function lockedPageElements(root: Element): LockedPagePosition[] {
  const list = Array.from(root.children).find(
    (child) => child.localName.toLowerCase() === "lockedpages",
  );
  if (!list) return [];
  return childrenNamed(list, "lockedpage")
    .flatMap((element) => {
      const page = (element.getAttribute("PageNumber") || "").trim();
      const position = Number(element.getAttribute("Position"));
      const level = Number(element.getAttribute("LockLevel") || 0);
      if (!page || !Number.isInteger(position) || position < 0) return [];
      return [{ page, offset: 0, position, ...(level > 0 ? { level } : {}) }];
    })
    .sort((a, b) => a.position - b.position);
}

const paragraphStarts = (texts: string[]) => {
  let position = 0;
  return texts.map((text) => {
    const start = position;
    position += text.length + 1;
    return start;
  });
};

// Gives each locked page to the paragraph it starts in. Write breaks pages between paragraphs
// only, so a second lock in the same paragraph, or one past the end of the script, is dropped.
export function attachLockedPages(paragraphs: ScreenplayParagraph[], locks: LockedPagePosition[]) {
  const starts = paragraphStarts(paragraphs.map(({ text }) => text));
  let index = 0;
  for (const { position, ...lock } of locks) {
    while (index + 1 < starts.length && starts[index + 1] <= position) index += 1;
    const paragraph = paragraphs[index];
    const offset = position - starts[index];
    if (!paragraph || paragraph.lockedPage || offset > paragraph.text.length) continue;
    paragraph.lockedPage = { ...lock, offset };
  }
}

// Positions count the text as exported, so edits since import move each lock with its paragraph.
export function serializeLockedPages(paragraphs: ScreenplayParagraph[]) {
  const texts = paragraphs.map(({ text }) => xmlSafeText(text));
  const starts = paragraphStarts(texts);
  const locks = paragraphs.flatMap(({ lockedPage }, index) =>
    lockedPage
      ? [
          {
            ...lockedPage,
            position: starts[index] + Math.min(lockedPage.offset, texts[index].length),
          },
        ]
      : [],
  );
  if (!locks.length) return "";
  const elements = locks.map(
    (lock, index) =>
      `    <LockedPage LevelIndex="${index}" LockLevel="${lock.level ?? 0}" PageNumber="${escapeXml(lock.page)}" Position="${lock.position}"/>`,
  );
  return `  <LockedPages>\n${elements.join("\n")}\n  </LockedPages>\n`;
}
