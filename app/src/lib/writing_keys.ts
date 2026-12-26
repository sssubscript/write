import {
  deleteAtSelection,
  insertLineBreak,
  insertsLineBreak,
  mergeWithNextElement,
} from "./editor_key_behavior";
import {
  cycleParagraphType,
  nextParagraphType,
  type ParagraphType,
  type ScreenplayParagraph,
} from "./fdx";
import type { LocalProject } from "./project";

export type WritingProject = Pick<
  LocalProject,
  | "updateParagraph"
  | "deleteParagraph"
  | "joinParagraph"
  | "commitParagraph"
  | "changeParagraphType"
  | "insertParagraphBefore"
  | "asOneUndoStep"
  | "asOneUpdate"
>;

/** Everything a key press in a paragraph editor needs to act on the shared document. */
export type WritingKeyContext = {
  key: string;
  shiftKey: boolean;
  paragraph: ScreenplayParagraph;
  paragraphs: ScreenplayParagraph[];
  text: string;
  start: number;
  end: number;
  project: WritingProject;
  setCaret: (offset: number) => void;
  focusParagraph: (paragraphId: string, at?: boolean | { start: number; end: number }) => void;
  insertElement: (afterId: string, type: ParagraphType) => Promise<void>;
};

type WritingKeyAction = {
  matches: (context: WritingKeyContext) => boolean;
  run: (context: WritingKeyContext) => void | Promise<void>;
};

const replaceText = (context: WritingKeyContext, result: { text: string; caret: number }) => {
  context.setCaret(result.caret);
  context.project.updateParagraph(context.paragraph.id, result.text);
};

const followingParagraph = ({ paragraph, paragraphs }: WritingKeyContext) =>
  paragraphs[paragraphs.findIndex((item) => item.id === paragraph.id) + 1];

const deleteSelectedText = (context: WritingKeyContext) => {
  const result = deleteAtSelection(context.text, context.start, context.end);
  if (result) replaceText(context, result);
};

const deleteEmptyParagraphForward = async (context: WritingKeyContext) => {
  const nextId = followingParagraph(context)?.id;
  if (!nextId) return;
  await context.project.deleteParagraph(context.paragraph.id);
  context.focusParagraph(nextId);
};

// Dropping the next paragraph and appending its text are one undo step and one update, so
// undo never passes through a state with the joined text missing, and neither do collaborators.
const mergeFollowingParagraph = async (context: WritingKeyContext) => {
  const nextParagraph = followingParagraph(context);
  if (!nextParagraph) return;
  const merged = mergeWithNextElement(context.text, nextParagraph.text);
  const { project } = context;
  // One undo step and one update, and the following paragraph's notes move with its text
  // rather than going with it (#403, #404).
  await project.asOneUndoStep(() =>
    project.asOneUpdate(() => {
      context.setCaret(merged.caret);
      return project.joinParagraph(context.paragraph.id, merged.text, {
        paragraphId: nextParagraph.id,
        keptFrom: 0,
        offset: context.text.length,
      });
    }),
  );
};

const deleteForward = async (context: WritingKeyContext) => {
  const result = deleteAtSelection(context.text, context.start, context.end);
  if (result) replaceText(context, result);
  else await mergeFollowingParagraph(context);
};

// Signing the commit can wait on a token refresh, so the new element and the caret move first;
// otherwise text typed in the meantime would land in the previous paragraph.
const startNextElement = async ({ paragraph, project, text, insertElement }: WritingKeyContext) => {
  project.updateParagraph(paragraph.id, text);
  const committed = project.commitParagraph(paragraph.id);
  await insertElement(paragraph.id, nextParagraphType(paragraph.type));
  await committed;
};

const precedingParagraph = ({ paragraph, paragraphs }: WritingKeyContext) =>
  paragraphs[paragraphs.findIndex((item) => item.id === paragraph.id) - 1];

// Enter at the start of a non-empty paragraph pushes it down: the new empty element goes above
// it, typed as it would follow the previous paragraph (or as the paragraph itself when first),
// and the caret stays at the start of the original text.
const pushParagraphDown = async (context: WritingKeyContext) => {
  const { paragraph, project, text } = context;
  const previous = precedingParagraph(context);
  project.updateParagraph(paragraph.id, text);
  const committed = project.commitParagraph(paragraph.id);
  context.setCaret(0);
  await project.insertParagraphBefore(
    paragraph.id,
    previous ? nextParagraphType(previous.type) : paragraph.type,
  );
  await committed;
};

// Changing the type keeps the caret, or the selection, where it was in the paragraph.
const cycleElementType = async ({
  shiftKey,
  paragraph,
  project,
  text,
  start,
  end,
  focusParagraph,
}: WritingKeyContext) => {
  project.updateParagraph(paragraph.id, text);
  const committed = project.commitParagraph(paragraph.id);
  const type = cycleParagraphType(paragraph.type, shiftKey ? -1 : 1);
  await project.changeParagraphType(paragraph.id, type);
  focusParagraph(paragraph.id, { start, end });
  await committed;
};

const deleteEmptyParagraphBackward = async ({
  paragraph,
  project,
  focusParagraph,
}: WritingKeyContext) => {
  const previousId = await project.deleteParagraph(paragraph.id);
  if (previousId) focusParagraph(previousId, true);
};

const isAtNonEmptyStart = ({ start, end, text }: WritingKeyContext) =>
  start === 0 && end === 0 && text !== "";

const isDeletion = (key: string) => key === "Delete" || key === "Backspace";

// Checked in order; the first matching action handles the key and suppresses the browser default.
const writingKeyActions: WritingKeyAction[] = [
  { matches: (c) => isDeletion(c.key) && c.start !== c.end, run: deleteSelectedText },
  { matches: (c) => c.key === "Delete" && c.text === "", run: deleteEmptyParagraphForward },
  { matches: (c) => c.key === "Delete", run: deleteForward },
  {
    matches: (c) =>
      c.key === "Enter" && insertsLineBreak(c.start, c.end, c.text.length, c.shiftKey),
    run: (c) => replaceText(c, insertLineBreak(c.text, c.start, c.end)),
  },
  {
    matches: (c) => c.key === "Enter" && !c.shiftKey && isAtNonEmptyStart(c),
    run: pushParagraphDown,
  },
  { matches: (c) => c.key === "Enter" && !c.shiftKey, run: startNextElement },
  { matches: (c) => c.key === "Tab", run: cycleElementType },
  // Left to the browser, Backspace at the start of a paragraph merges it into the previous
  // editable sibling: the annotation backdrop, which never reaches the document.
  { matches: (c) => c.key === "Backspace" && isAtNonEmptyStart(c), run: () => undefined },
  { matches: (c) => c.key === "Backspace" && c.text === "", run: deleteEmptyParagraphBackward },
];

/** The editor action for a key press in a paragraph, or undefined to let the browser handle it. */
export const writingKeyAction = (context: WritingKeyContext) =>
  writingKeyActions.find((action) => action.matches(context));
