import { useState } from "react";
import type { LocalProject } from "../lib/project";
import { DialogShell } from "./DialogShell";

export function CheckpointDialog({
  open,
  onOpenChange,
  portalRoot,
  project,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  portalRoot: HTMLElement | null;
  project: LocalProject | null;
}) {
  const [message, setMessage] = useState("");
  const save = () =>
    void project?.checkpoint(message).then(() => {
      onOpenChange(false);
      setMessage("");
    });

  return (
    <DialogShell
      open={open}
      onOpenChange={onOpenChange}
      portalRoot={portalRoot}
      className="dialog-content compact-dialog"
      title="Save signed version"
      description="This creates the next version and resets the automatic-save timer."
      actionLabel="Save version"
      onAction={save}
    >
      <input
        autoFocus
        value={message}
        onChange={(event) => setMessage(event.target.value)}
        placeholder="What changed?"
      />
    </DialogShell>
  );
}
