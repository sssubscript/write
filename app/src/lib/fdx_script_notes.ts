import type { FdxNote, ScreenplayParagraph } from "./fdx_types";
import { childrenNamed, isNamed, isTextNode, textParagraphs } from "./fdx_xml";

/** A note found in a paragraph: its text and where it sits among the paragraph's text runs. */
type PlacedNote = { body: string; start: number; end: number };

export type ParsedParagraph = { paragraph: ScreenplayParagraph; notes: PlacedNote[] };

// A script note holds its own paragraphs; each becomes a line of the Write note.
const noteBody = (note: Element) => {
  const lines = childrenNamed(note, "paragraph").map((paragraph) =>
    childrenNamed(paragraph, "text")
      .map((text) => text.textContent || "")
      .join(""),
  );
  return (lines.length ? lines.join("\n") : note.textContent || "").trim();
};

/**
 * The paragraph's text runs (its <Text> elements, or its own text nodes when it has none) and
 * the script notes among them. A note marks the run after it, or the run before it when it
 * comes last, which is how `serializeFdx` writes a note back out.
 */
function paragraphRuns(element: Element) {
  const hasTextElements = childrenNamed(element, "text").length > 0;
  const runs: { start: number; end: number }[] = [];
  const markers: { body: string; run: number }[] = [];
  let offset = 0;
  for (const node of Array.from(element.childNodes)) {
    if (isNamed(node, "scriptnote")) {
      const body = noteBody(node as Element);
      if (body) markers.push({ body, run: runs.length });
      continue;
    }
    const isRun = hasTextElements ? isNamed(node, "text") : isTextNode(node);
    const length = isRun ? (node.textContent || "").length : 0;
    if (!length) continue;
    runs.push({ start: offset, end: offset + length });
    offset += length;
  }
  return { runs, markers };
}

/** The script notes in `element`, each placed on the text of `paragraph`, read from it. */
export function paragraphNotes(element: Element, paragraph: ScreenplayParagraph): PlacedNote[] {
  const { runs, markers } = paragraphRuns(element);
  return markers.map(({ body, run }) => {
    const marked = runs[Math.min(run, runs.length - 1)];
    // directText() drops whitespace-only text, so a note there has no text to mark yet.
    return marked && paragraph.text ? { body, ...marked } : { body, start: 0, end: 0 };
  });
}

/**
 * Notes on a paragraph with no text (which an empty action paragraph's import drops) mark the
 * next paragraph with text instead, or the last one when none follows, so no note is lost.
 */
export function placeNotes(parsed: ParsedParagraph[], kept: ScreenplayParagraph[]): FdxNote[] {
  const keptIds = new Set(kept.map((paragraph) => paragraph.id));
  const hasText = (paragraph: ScreenplayParagraph) =>
    keptIds.has(paragraph.id) && paragraph.text.length > 0;
  const notes: FdxNote[] = [];
  let orphans: string[] = [];
  const mark = (paragraph: ScreenplayParagraph, body: string, start: number, end: number) =>
    notes.push({
      paragraphId: paragraph.id,
      start,
      end,
      quote: paragraph.text.slice(start, end),
      body,
    });
  for (const { paragraph, notes: placed } of parsed) {
    if (!hasText(paragraph)) {
      orphans.push(...placed.map((note) => note.body));
      continue;
    }
    for (const body of orphans) mark(paragraph, body, 0, paragraph.text.length);
    orphans = [];
    for (const note of placed) mark(paragraph, note.body, note.start, note.end);
  }
  const last = kept.filter(hasText).at(-1);
  if (last) for (const body of orphans) mark(last, body, 0, last.text.length);
  return notes;
}

export const scriptNote = (body: string) => `<ScriptNote>${textParagraphs(body)}</ScriptNote>`;
