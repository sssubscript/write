import { useState } from "react";
import type { LocalProject } from "../lib/project";
import { DialogShell } from "./DialogShell";

const randomRoom = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
};

/** Joins (or creates) the collaboration room named in the URL fragment and opens the dialog. */
export function useShareDraft(project: LocalProject | null) {
  const [shareOpen, setShareOpen] = useState(false);
  const share = () => {
    if (!project) return;
    const parameters = new URLSearchParams(location.hash.slice(1));
    const room = parameters.get("room") || randomRoom();
    parameters.set("room", room);
    history.replaceState(null, "", `${location.pathname}${location.search}#${parameters}`);
    project.connect(room);
    setShareOpen(true);
  };
  return { shareOpen, setShareOpen, share };
}

export function ShareDialog({
  open,
  onOpenChange,
  portalRoot,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  portalRoot: HTMLElement | null;
}) {
  return (
    <DialogShell
      open={open}
      onOpenChange={onOpenChange}
      portalRoot={portalRoot}
      className="dialog-content compact-dialog"
      title="Share this local draft"
      description="The fragment below is the room secret. The signaling service coordinates peers but never receives the draft."
      closeLabel="Done"
      actionLabel="Copy invite link"
      onAction={() => void navigator.clipboard.writeText(location.href)}
    >
      <input readOnly value={location.href} onFocus={(event) => event.currentTarget.select()} />
      <div className="privacy-note">
        <span>◉</span>
        <p>
          <strong>No project upload</strong>Your browser sends encrypted Yjs updates directly to
          invited peers. TURN may relay encrypted transport when direct connections fail.
        </p>
      </div>
    </DialogShell>
  );
}
