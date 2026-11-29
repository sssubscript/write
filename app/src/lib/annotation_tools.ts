import type { AnnotationKind } from "./project";

export const annotationTools: { kind: AnnotationKind; label: string; key: string }[] = [
  { kind: "highlight", label: "Highlight", key: "H" },
  { kind: "strikethrough", label: "Strike", key: "S" },
  { kind: "replace", label: "Replace", key: "R" },
  { kind: "comment", label: "Comment", key: "C" },
];

/** The markup tool a key press selects in Annotate mode, if any. */
export const annotationToolForKey = (key: string) =>
  annotationTools.find((item) => item.key.toLowerCase() === key.toLowerCase());
