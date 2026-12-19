import { useRef, useState } from "react";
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
  // One save at a time: a second Enter or click while a save is still signing would
  // otherwise start an overlapping save of the same version.
  const saving = useRef(false);
  const save = () => {
    if (!project || saving.current) return;
    saving.current = true;
    void project
      .checkpoint(message)
      .then(() => {
        onOpenChange(false);
        setMessage("");
      })
      .finally(() => {
        saving.current = false;
      });
  };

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
        onKeyDown={(event) => {
          // Enter saves, as it does in New script; not while an IME is composing text.
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          save();
        }}
        placeholder="What changed?"
      />
    </DialogShell>
  );
}
