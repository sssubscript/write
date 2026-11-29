export type EditorMode = "write" | "annotate";

export const editorModes: Record<
  EditorMode,
  { label: string; description: string; toolbarLabel: string }
> = {
  write: {
    label: "Write",
    description: "Enter starts the next element · Tab changes its type",
    toolbarLabel: "Writing tools",
  },
  annotate: {
    label: "Annotate",
    description: "Select text and add signed notes",
    toolbarLabel: "Annotation tools",
  },
};
