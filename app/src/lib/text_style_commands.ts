import { paragraphEditor } from "./caret";
import { textPosition } from "./caret_geometry";
import {
  expandedSelectionRange,
  paragraphEditorSelector,
  selectedParagraphRanges,
} from "./dom_selection";
import type { ScreenplayParagraph, TextStyle } from "./fdx";
import type { LocalProject } from "./project";

/** The styles Write's editor can apply, by the letter of their Cmd/Ctrl shortcut. */
const shortcutStyles: Record<string, TextStyle> = { b: "bold", i: "italic", u: "underline" };

/** The styles the browser's own formatting commands (`beforeinput`) ask for. */
const inputTypeStyles: Record<string, TextStyle> = {
  formatBold: "bold",
  formatItalic: "italic",
  formatUnderline: "underline",
};

const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform);

type ShortcutKey = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">;

/**
 * The style a key press toggles: Cmd+B, Cmd+I and Cmd+U on macOS, Ctrl+B, Ctrl+I and Ctrl+U
 * elsewhere. Ctrl+B on macOS keeps its usual "back one character" meaning.
 */
export const styleShortcut = (event: ShortcutKey, mac = isMac()): TextStyle | null => {
  if (event.altKey || event.shiftKey) return null;
  if (mac ? !event.metaKey || event.ctrlKey : !event.ctrlKey || event.metaKey) return null;
  return shortcutStyles[event.key.toLowerCase()] ?? null;
};

/** Whether a native input is one of the browser's formatting commands, and which style it asks for. */
export const formatInputStyle = (inputType: string) =>
  inputType.startsWith("format") ? (inputTypeStyles[inputType] ?? null) : undefined;

type SelectionPoint = { paragraphId: string; offset: number };

// Puts the selection back between two paragraph text offsets, keeping its direction, once the
// restyled paragraphs have rendered. Rebuilding a paragraph's style spans drops a selection edge
// that sits in another paragraph, as when the selection spans several.
const restoreSelection = (anchor: SelectionPoint, focus: SelectionPoint) => {
  const position = ({ paragraphId, offset }: SelectionPoint) => {
    const editor = paragraphEditor(paragraphId);
    return editor && textPosition(editor, offset);
  };
  const from = position(anchor);
  const to = position(focus);
  if (from && to)
    window.getSelection()?.setBaseAndExtent(from.node, from.offset, to.node, to.offset);
};

const isBackward = (range: Range) => {
  const selection = window.getSelection();
  return selection?.anchorNode === range.endContainer && selection.anchorOffset === range.endOffset;
};

/**
 * Toggles `style` over the selected text of every paragraph in it, in the shared document, and
 * keeps the selection where it was. Does nothing at a collapsed caret.
 */
export const toggleSelectionStyle = (
  project: LocalProject,
  paragraphs: ScreenplayParagraph[],
  style: TextStyle,
) => {
  const range = expandedSelectionRange();
  const selected = range ? selectedParagraphRanges(paragraphEditorSelector, paragraphs) : [];
  const first = selected[0];
  const last = selected.at(-1);
  if (!range || !first || !last) return null;
  const start = { paragraphId: first.paragraph.id, offset: first.start };
  const end = { paragraphId: last.paragraph.id, offset: last.end };
  const backward = isBackward(range);
  const on = project.toggleStyle(
    selected.map(({ paragraph, start, end }) => ({ paragraphId: paragraph.id, start, end })),
    style,
  );
  requestAnimationFrame(() =>
    backward ? restoreSelection(end, start) : restoreSelection(start, end),
  );
  return on;
};
