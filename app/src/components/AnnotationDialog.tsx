import type { AnnotationDraft } from "../hooks/useAnnotationDraft";
import type { AnnotationKind } from "../lib/project";
import { DialogShell } from "./DialogShell";

export function AnnotationDialog({
  draft,
  tool,
  portalRoot,
}: {
  draft: AnnotationDraft;
  tool: AnnotationKind;
  portalRoot: HTMLElement | null;
}) {
  const save = () => void draft.saveAnnotation();
  const handleKey = (event: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      draft.setDialogOpen(false);
    } else if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      save();
    }
  };
  const quote = draft.selection?.ranges
    .map((range) => range.paragraph.text.slice(range.start, range.end))
    .join(" ");

  return (
    <DialogShell
      open={draft.dialogOpen}
      onOpenChange={draft.setDialogOpen}
      portalRoot={portalRoot}
      title={tool === "replace" ? "Suggest replacement" : `Add ${tool} note`}
      description={<>“{quote}”</>}
      actionLabel="Sign and add"
      onAction={save}
    >
      {tool === "replace" && (
        <input
          autoFocus
          value={draft.replacement}
          onChange={(event) => draft.setReplacement(event.target.value)}
          onKeyDown={handleKey}
          placeholder="Replacement text"
        />
      )}
      <textarea
        autoFocus={tool !== "replace"}
        value={draft.note}
        onChange={(event) => draft.setNote(event.target.value)}
        onKeyDown={handleKey}
        placeholder="Add context for collaborators…"
      />
    </DialogShell>
  );
}
