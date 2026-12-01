import { useState } from "react";
import type { LocalProject } from "../lib/project";
import { randomRoomSecret } from "../lib/share_room";
import { DialogShell } from "./DialogShell";

/** Joins (or creates) the collaboration room named in the URL fragment and opens the dialog. */
export function useShareDraft(project: LocalProject | null) {
  const [shareOpen, setShareOpen] = useState(false);
  const share = () => {
    if (!project) return;
    const parameters = new URLSearchParams(location.hash.slice(1));
    const room = parameters.get("room") || randomRoomSecret();
    parameters.set("room", room);
    history.replaceState(null, "", `${location.pathname}${location.search}#${parameters}`);
    void project.connect(room);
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
      description="Anyone with this link can join and edit. The part after # is the room key and never leaves your browser: signaling relays only see a hash of it, and it encrypts every signaling message, so relays can't join the room or read the draft."
      closeLabel="Done"
      actionLabel="Copy invite link"
      onAction={() => void navigator.clipboard.writeText(location.href)}
    >
      <input readOnly value={location.href} onFocus={(event) => event.currentTarget.select()} />
      <div className="privacy-note">
        <span>◉</span>
        <p>
          <strong>No project upload</strong>Your browser syncs the draft directly with invited peers
          over encrypted WebRTC. TURN may relay that encrypted transport when direct connections
          fail.
        </p>
      </div>
    </DialogShell>
  );
}
