import type { FdxExportNote } from "./fdx";
import { anchoredAnnotation } from "./project_annotations";
import type { AnnotationEntry } from "./project_types";

/**
 * Write notes as Final Draft script notes (#457), where later edits moved them. A replacement is
 * part of the note's text, since Final Draft notes have no field for it; a highlight or strike
 * with no text has nothing to say and is left out.
 */
export const scriptNotes = (annotations: AnnotationEntry[]): FdxExportNote[] =>
  annotations.map(anchoredAnnotation).map((note) => ({
    paragraphId: note.paragraphId,
    start: note.start,
    end: note.end,
    body: [
      note.body.trim(),
      note.kind === "replace" ? `Replace with: ${note.replacement ?? ""}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
  }));
