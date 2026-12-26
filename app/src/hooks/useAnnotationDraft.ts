import { useRef, useState } from "react";
import {
  annotationSelectableSelector,
  type ParagraphRange,
  selectedParagraphRanges,
} from "../lib/dom_selection";
import type { EditorMode } from "../lib/editor_mode";
import type { ScreenplayParagraph } from "../lib/fdx";
import type { AnnotationKind, LocalProject } from "../lib/project";
import { useSettledSelection } from "./useSettledSelection";

export type AnnotationSelection = { ranges: ParagraphRange[] };

const rangesKey = (ranges: ParagraphRange[]) =>
  ranges.map((range) => `${range.paragraph.id}:${range.start}-${range.end}`).join(",");

type NoteFields = { tool: AnnotationKind; note: string; replacement: string };

/** The range a textarea selection covers, or none outside Annotate mode or for a caret. */
function textareaRanges(
  annotating: boolean,
  paragraph: ScreenplayParagraph,
  target: HTMLTextAreaElement,
): ParagraphRange[] {
  const { selectionStart: start, selectionEnd: end } = target;
  return annotating && start !== end ? [{ paragraph, start, end }] : [];
}

/** The document selection's ranges when it differs from the one last noted, or null when it does not. */
function unnotedSelection(paragraphs: ScreenplayParagraph[], lastNoted: string | null) {
  const ranges = selectedParagraphRanges(annotationSelectableSelector, paragraphs);
  const key = ranges.length ? rangesKey(ranges) : null;
  return key === lastNoted ? null : { key, ranges };
}

const addRangeAnnotations = (
  project: LocalProject,
  ranges: ParagraphRange[],
  { tool, note, replacement }: NoteFields,
) =>
  Promise.all(
    ranges.map((range) =>
      project.addAnnotation({
        paragraphId: range.paragraph.id,
        kind: tool,
        start: range.start,
        end: range.end,
        quote: range.paragraph.text.slice(range.start, range.end),
        body: note,
        ...(tool === "replace" ? { replacement } : {}),
      }),
    ),
  );

export type AnnotationDraft = ReturnType<typeof useAnnotationDraft>;

/** The note being written in Annotate mode: the selected text and the dialog that signs it. */
export function useAnnotationDraft(
  project: LocalProject | null,
  mode: EditorMode,
  paragraphs: ScreenplayParagraph[],
  tool: AnnotationKind,
) {
  const [selection, setSelection] = useState<AnnotationSelection | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [note, setNote] = useState("");
  const [replacement, setReplacement] = useState("");
  // The selection the dialog last opened for, so a settled selection opens it only once.
  const lastNoted = useRef<string | null>(null);

  const annotating = mode === "annotate";

  const startNote = (ranges: ParagraphRange[]) => {
    if (!ranges.length) return;
    lastNoted.current = rangesKey(ranges);
    setSelection({ ranges });
    setNote("");
    setReplacement("");
    setDialogOpen(true);
  };

  const selectText = (paragraph: ScreenplayParagraph, target: HTMLTextAreaElement) =>
    startNote(textareaRanges(annotating && Boolean(project), paragraph, target));

  const selectAcrossElements = () => {
    if (annotating) startNote(selectedParagraphRanges(annotationSelectableSelector, paragraphs));
  };

  // Touch handles and the keyboard select without a mouseup, so also act once a selection settles.
  useSettledSelection(annotating && Boolean(project), () => {
    const unnoted = !dialogOpen && unnotedSelection(paragraphs, lastNoted.current);
    if (!unnoted) return;
    lastNoted.current = unnoted.key;
    startNote(unnoted.ranges);
  });

  const saveAnnotation = async () => {
    if (!project || !selection) return;
    await addRangeAnnotations(project, selection.ranges, { tool, note, replacement });
    setDialogOpen(false);
    setSelection(null);
    setNote("");
    setReplacement("");
  };

  return {
    selection,
    dialogOpen,
    setDialogOpen,
    note,
    setNote,
    replacement,
    setReplacement,
    selectText,
    selectAcrossElements,
    saveAnnotation,
  };
}
