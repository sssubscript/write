import type { ScreenplayParagraph } from "./fdx";
import type { LocalProject } from "./project";
import type { PastedParagraph } from "./screenplay_clipboard";

export type PasteProject = Pick<
  LocalProject,
  "updateParagraph" | "commitParagraph" | "insertParagraph" | "changeParagraphType"
>;

/** Where the caret belongs once a paste has been applied. */
export type PasteCaret = { paragraphId: string; offset: number };

/**
 * Replaces `start`..`end` of `paragraph` with the pasted paragraphs through the project API.
 * The first pasted paragraph joins the text before the selection, each later one becomes a new
 * element of its own type, and the text after the selection follows the last one. Several of
 * Write's elements pasted at the end of an element all become new elements after it.
 */
export async function pasteIntoParagraph(
  project: PasteProject,
  paragraph: ScreenplayParagraph,
  start: number,
  end: number,
  pasted: PastedParagraph[],
): Promise<PasteCaret> {
  const before = paragraph.text.slice(0, start);
  const after = paragraph.text.slice(end);
  // Whole elements pasted after the end of an element follow it rather than joining it.
  if (pasted.length > 1 && pasted[0].type && before !== "" && after === "")
    return appendParagraphs(project, paragraph, pasted);
  const [first, ...rest] = pasted;
  if (!first) {
    project.updateParagraph(paragraph.id, `${before}${after}`);
    return { paragraphId: paragraph.id, offset: before.length };
  }
  const firstText = `${before}${first.text}`;
  project.updateParagraph(paragraph.id, rest.length ? firstText : `${firstText}${after}`);
  await project.commitParagraph(paragraph.id);
  // A paste at the start of an element that ends up holding only pasted text takes its type.
  if (first.type && before === "" && (rest.length || after === ""))
    await project.changeParagraphType(paragraph.id, first.type);
  return appendParagraphs(
    project,
    paragraph,
    rest,
    { paragraphId: paragraph.id, offset: firstText.length },
    after,
  );
}

// Inserts each pasted paragraph as a new element after the caret's, with `after` appended to
// the last one.
async function appendParagraphs(
  project: PasteProject,
  paragraph: ScreenplayParagraph,
  pasted: PastedParagraph[],
  caret: PasteCaret = { paragraphId: paragraph.id, offset: paragraph.text.length },
  after = "",
) {
  let current = caret;
  for (const [index, item] of pasted.entries()) {
    const id = await project.insertParagraph(current.paragraphId, item.type || paragraph.type);
    project.updateParagraph(id, index === pasted.length - 1 ? `${item.text}${after}` : item.text);
    await project.commitParagraph(id);
    current = { paragraphId: id, offset: item.text.length };
  }
  return current;
}
