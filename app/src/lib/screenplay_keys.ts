import { selectAllParagraphs, stepAcrossParagraphEdge } from "./caret";
import { editedParagraphElement, selectionOffsetsWithin } from "./dom_selection";
import type { ParagraphType, ScreenplayParagraph } from "./fdx";
import type { ScreenplayEditing } from "./screenplay_editing";
import { replaceAcrossParagraphs } from "./screenplay_editing";
import { styleShortcut, toggleSelectionStyle } from "./text_style_commands";
import { type WritingKeyContext, writingKeyAction } from "./writing_keys";

const isDeletionKey = (key: string) => key === "Backspace" || key === "Delete";

// A key that types one character, rather than a shortcut, a dead key, or a named key.
const typesCharacter = (event: React.KeyboardEvent<HTMLDivElement>) =>
  event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey;

/** Inserts a new element of `type` after a paragraph and moves the caret into it. */
export const insertElement = async (
  { project, focusParagraph }: ScreenplayEditing,
  afterId: string,
  type: ParagraphType,
) => {
  focusParagraph(await project.insertParagraph(afterId, type));
};

const writingKeyContext = (
  editing: ScreenplayEditing,
  event: React.KeyboardEvent<HTMLDivElement>,
  paragraph: ScreenplayParagraph,
  text: string,
  selection: { start: number; end: number },
): WritingKeyContext => ({
  key: event.key,
  shiftKey: event.shiftKey,
  paragraph,
  paragraphs: editing.paragraphs,
  text,
  ...selection,
  project: editing.project,
  setCaret: (offset) => {
    editing.pendingCaret.current = { paragraphId: paragraph.id, offset };
  },
  focusParagraph: editing.focusParagraph,
  insertElement: (afterId, type) => insertElement(editing, afterId, type),
});

const replacesSelection = (event: React.KeyboardEvent<HTMLDivElement>) =>
  !event.nativeEvent.isComposing &&
  (event.key === "Enter" || isDeletionKey(event.key) || typesCharacter(event));

// Typing, deleting, or pressing Enter over a selection that spans paragraphs replaces it in
// the document; the browser default would only remove the paragraphs from the page.
const replaceSelectionAcrossElements = (
  editing: ScreenplayEditing,
  event: React.KeyboardEvent<HTMLDivElement>,
) => {
  if (!replacesSelection(event)) return false;
  const replaced = replaceAcrossParagraphs(editing, typesCharacter(event) ? event.key : "");
  if (!replaced) return false;
  event.preventDefault();
  if (event.key === "Enter") {
    // Enter then acts on the joined paragraph as it would at a collapsed caret.
    void replaced.then(async ({ paragraph, text, caret }) => {
      const context = writingKeyContext(editing, event, paragraph, text, {
        start: caret,
        end: caret,
      });
      await writingKeyAction(context)?.run(context);
    });
  }
  return true;
};

const runWritingKey = async (
  editing: ScreenplayEditing,
  event: React.KeyboardEvent<HTMLDivElement>,
  paragraph: ScreenplayParagraph,
  target: HTMLElement,
) => {
  if (event.nativeEvent.isComposing) return;
  const context = writingKeyContext(
    editing,
    event,
    paragraph,
    target.textContent || "",
    selectionOffsetsWithin(target),
  );
  const action = writingKeyAction(context);
  if (!action) return;
  event.preventDefault();
  await action.run(context);
};

const horizontalArrows: Record<string, "backward" | "forward"> = {
  ArrowLeft: "backward",
  ArrowRight: "forward",
};

// ArrowLeft/ArrowRight at a paragraph's start or end continue into the neighbouring paragraph,
// including one on another page.
const stepAcrossParagraphs = (event: React.KeyboardEvent<HTMLDivElement>) => {
  const direction = horizontalArrows[event.key];
  if (!direction || event.ctrlKey || event.metaKey || event.altKey) return false;
  if (event.nativeEvent.isComposing) return false;
  if (!stepAcrossParagraphEdge(event.currentTarget, direction, event.shiftKey)) return false;
  event.preventDefault();
  return true;
};

const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform);

// Cmd+A on macOS, Ctrl+A elsewhere. Ctrl+A on macOS keeps its usual "start of line" meaning.
const isSelectAll = (event: React.KeyboardEvent<HTMLDivElement>) =>
  event.key.toLowerCase() === "a" &&
  !event.shiftKey &&
  !event.altKey &&
  (isMac() ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey);

// Select All selects every paragraph on every page, so the cross-paragraph edits that follow
// reach the document.
const selectAllAcrossPages = (event: React.KeyboardEvent<HTMLDivElement>) => {
  if (!isSelectAll(event) || event.nativeEvent.isComposing) return false;
  if (!selectAllParagraphs(event.currentTarget)) return false;
  event.preventDefault();
  return true;
};

// Cmd/Ctrl+B, I and U toggle bold, italic and underline on the selection in the document. The
// browser's own formatting would wrap the text in elements the document never sees.
const toggleStyleShortcut = (
  editing: ScreenplayEditing,
  event: React.KeyboardEvent<HTMLDivElement>,
) => {
  const style = styleShortcut(event);
  if (!style || event.nativeEvent.isComposing) return false;
  event.preventDefault();
  toggleSelectionStyle(editing.project, editing.paragraphs, style);
  return true;
};

/**
 * Handles a key press in the screenplay: a style shortcut, Select All, stepping the caret between paragraphs, a
 * cross-paragraph replacement, or a writing key.
 */
export const handleScreenplayKey = (
  editing: ScreenplayEditing,
  event: React.KeyboardEvent<HTMLDivElement>,
) => {
  if (toggleStyleShortcut(editing, event)) return;
  if (selectAllAcrossPages(event)) return;
  if (stepAcrossParagraphs(event)) return;
  if (replaceSelectionAcrossElements(editing, event)) return;
  const paragraphElement = editedParagraphElement(event.target);
  const paragraph = editing.paragraphs.find(
    (item) => item.id === paragraphElement?.dataset.paragraphId,
  );
  if (paragraph && paragraphElement)
    void runWritingKey(editing, event, paragraph, paragraphElement);
};
