import {
  normalizeStyledRuns,
  type ScreenplayParagraph,
  type StyledRun,
  sliceStyledRuns,
} from "./fdx";
import type { LocalProject } from "./project";
import type { PastedParagraph } from "./screenplay_clipboard";

export type PasteProject = Pick<
  LocalProject,
  | "updateParagraph"
  | "commitParagraph"
  | "insertParagraphs"
  | "changeParagraphType"
  | "asOneUpdate"
  | "restyleParagraphRange"
>;

/** Where the caret belongs once a paste has been applied. */
export type PasteCaret = { paragraphId: string; offset: number };

/**
 * Replaces `start`..`end` of `paragraph` with the pasted paragraphs through the project API.
 * The first pasted paragraph joins the text before the selection, each later one becomes a new
 * element of its own type, and the text after the selection follows the last one. Several of
 * Write's elements pasted at the end of an element all become new elements after it.
 *
 * Every document change goes in as one update, so collaborators see the paste arrive whole
 * rather than element by element (#336); its signed operations are logged afterwards.
 */
export async function pasteIntoParagraph(
  project: PasteProject,
  paragraph: ScreenplayParagraph,
  start: number,
  end: number,
  pasted: PastedParagraph[],
): Promise<PasteCaret> {
  const signing: Promise<unknown>[] = [];
  const caret = project.asOneUpdate(() =>
    applyPaste(project, paragraph, start, end, { pasted, signing }),
  );
  await Promise.all(signing);
  return caret;
}

type Paste = { pasted: PastedParagraph[]; signing: Promise<unknown>[] };

/**
 * Makes the document changes for pasting over `start`..`end` of `paragraph` without waiting on
 * anything, so they stay in the one update of a caller's `asOneUpdate`, together with any
 * other changes it makes, such as joining a selection that spans paragraphs. Signing still in
 * progress is collected in `signing`.
 */
export function applyPaste(
  project: PasteProject,
  paragraph: ScreenplayParagraph,
  start: number,
  end: number,
  paste: Paste,
): PasteCaret {
  return applyPasteAround(
    project,
    paragraph,
    paragraph.text.slice(0, start),
    paragraph.text.slice(end),
    paste,
  );
}

function applyPasteAround(
  project: PasteProject,
  paragraph: ScreenplayParagraph,
  before: string,
  after: string,
  { pasted, signing }: Paste,
): PasteCaret {
  // Whole elements pasted after the end of an element follow it rather than joining it.
  if (pasted.length > 1 && pasted[0].type && before !== "" && after === "")
    return appendParagraphs(project, paragraph, pasted);
  const [first, ...rest] = pasted;
  // The selection the paste replaces, and with later elements the text after it, which moves to
  // the last of them; passed on so notes the paste runs past end where it starts (#418).
  const replaced = {
    start: before.length,
    end: paragraph.text.length - (rest.length ? 0 : after.length),
  };
  if (!first) {
    project.updateParagraph(paragraph.id, `${before}${after}`, replaced);
    return { paragraphId: paragraph.id, offset: before.length };
  }
  const firstText = `${before}${first.text}`;
  project.updateParagraph(paragraph.id, rest.length ? firstText : `${firstText}${after}`, replaced);
  // Text copied from Write, which knows its type, keeps its own styles, plain text included,
  // rather than taking those of the text before it.
  if (first.type)
    project.restyleParagraphRange(paragraph.id, before.length, firstText.length, first.styles);
  signing.push(project.commitParagraph(paragraph.id));
  // A paste at the start of an element that ends up holding only pasted text takes its type.
  if (first.type && before === "" && (rest.length || after === ""))
    signing.push(project.changeParagraphType(paragraph.id, first.type));
  // The text after the selection keeps the styles it had here when it moves (#477).
  const afterStyles = sliceStyledRuns(
    paragraph.styles,
    paragraph.text.length - after.length,
    paragraph.text.length,
  );
  return appendParagraphs(
    project,
    paragraph,
    rest,
    { paragraphId: paragraph.id, offset: firstText.length },
    { text: after, styles: afterStyles },
  );
}

// The styles of `item` followed by `after`, whose runs count from its own start.
const stylesWithAfter = (item: PastedParagraph, after: Moved) =>
  normalizeStyledRuns(
    [
      ...(item.styles ?? []),
      ...(after.styles ?? []).map((run) => ({
        ...run,
        start: run.start + item.text.length,
        end: run.end + item.text.length,
      })),
    ],
    item.text.length + after.text.length,
  );

/** Text that moves to the end of the last pasted element, with its styled ranges. */
type Moved = { text: string; styles?: StyledRun[] };

// Inserts the pasted paragraphs as new elements after the caret's, with `after` appended to the
// last one in its own styles. They go in as one document change: one per element re-rendered the whole script
// each time, so a long paste took time growing with the square of its length (#326).
function appendParagraphs(
  project: PasteProject,
  paragraph: ScreenplayParagraph,
  pasted: PastedParagraph[],
  caret: PasteCaret = { paragraphId: paragraph.id, offset: paragraph.text.length },
  after: Moved = { text: "" },
): PasteCaret {
  const last = pasted.at(-1);
  if (!last) return caret;
  const ids = project.insertParagraphs(
    caret.paragraphId,
    pasted.map((item, index) => {
      const isLast = index === pasted.length - 1;
      const styles = isLast ? stylesWithAfter(item, after) : item.styles;
      return {
        type: item.type || paragraph.type,
        text: isLast ? `${item.text}${after.text}` : item.text,
        ...(styles?.length && { styles }),
      };
    }),
  );
  return { paragraphId: ids.at(-1) ?? caret.paragraphId, offset: last.text.length };
}
