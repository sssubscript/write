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

  const startNote = (ranges: ParagraphRange[]) => {
    lastNoted.current = rangesKey(ranges);
    setSelection({ ranges });
    setNote("");
    setReplacement("");
    setDialogOpen(true);
  };

  const selectText = (paragraph: ScreenplayParagraph, target: HTMLTextAreaElement) => {
    const { selectionStart: start, selectionEnd: end } = target;
    if (mode !== "annotate" || start === end || !project) return;
    startNote([{ paragraph, start, end }]);
  };

  const selectAcrossElements = () => {
    if (mode !== "annotate") return;
    const ranges = selectedParagraphRanges(annotationSelectableSelector, paragraphs);
    if (ranges.length) startNote(ranges);
  };

  // Touch handles and the keyboard select without a mouseup, so also act once a selection settles.
  useSettledSelection(mode === "annotate" && Boolean(project), () => {
    if (dialogOpen) return;
    const ranges = selectedParagraphRanges(annotationSelectableSelector, paragraphs);
    const key = ranges.length ? rangesKey(ranges) : null;
    if (key === lastNoted.current) return;
    lastNoted.current = key;
    if (ranges.length) startNote(ranges);
  });

  const saveAnnotation = async () => {
    if (!project || !selection) return;
    await Promise.all(
      selection.ranges.map((range) =>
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
