import { DialogShell } from "./DialogShell";

export function NewScriptDialog({
  open,
  onOpenChange,
  portalRoot,
  title,
  onTitleChange,
  onCreate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  portalRoot: HTMLElement | null;
  title: string;
  onTitleChange: (title: string) => void;
  onCreate: () => void;
}) {
  return (
    <DialogShell
      open={open}
      onOpenChange={onOpenChange}
      portalRoot={portalRoot}
      className="dialog-content compact-dialog"
      title="Start a new screenplay"
      description="Begin with a blank page. The draft stays on this device until you share it."
      actionLabel="Create blank script"
      onAction={onCreate}
    >
      <label className="field-label" htmlFor="new-script-title">
        Title
      </label>
      <input
        id="new-script-title"
        autoFocus
        value={title}
        onChange={(event) => onTitleChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") onCreate();
        }}
        placeholder="Untitled screenplay"
      />
    </DialogShell>
  );
}
