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
 * element of its own type, and the text after the selection follows the last one.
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
  let caret: PasteCaret = { paragraphId: paragraph.id, offset: firstText.length };
  for (const [index, item] of rest.entries()) {
    const id = await project.insertParagraph(caret.paragraphId, item.type || paragraph.type);
    project.updateParagraph(id, index === rest.length - 1 ? `${item.text}${after}` : item.text);
    await project.commitParagraph(id);
    caret = { paragraphId: id, offset: item.text.length };
  }
  return caret;
}
