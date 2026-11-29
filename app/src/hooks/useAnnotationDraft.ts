import { useState } from "react";
import {
  annotationSelectableSelector,
  type ParagraphRange,
  selectedParagraphRanges,
} from "../lib/dom_selection";
import type { EditorMode } from "../lib/editor_mode";
import type { ScreenplayParagraph } from "../lib/fdx";
import type { AnnotationKind, LocalProject } from "../lib/project";

export type AnnotationSelection = { ranges: ParagraphRange[] };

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

  const startNote = (ranges: ParagraphRange[]) => {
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
          replacement: tool === "replace" ? replacement : undefined,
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
