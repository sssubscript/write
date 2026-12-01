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
      description="Anyone with this link can join and edit the script. The #room fragment is the only secret, and the signaling relay sees it, so share the link like a password."
      closeLabel="Done"
      actionLabel="Copy invite link"
      onAction={() => void navigator.clipboard.writeText(location.href)}
    >
      <input readOnly value={location.href} onFocus={(event) => event.currentTarget.select()} />
      <div className="privacy-note">
        <span>◉</span>
        <p>
          <strong>Peer-to-peer, not end-to-end</strong>The script syncs directly between browsers
          in the room over connections encrypted in transit, and no server stores it. Anyone who
          knows the link, including whoever runs the signaling relay, could join and read it.
        </p>
      </div>
    </DialogShell>
  );
}
