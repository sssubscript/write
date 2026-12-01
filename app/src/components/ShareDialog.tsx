import { useState } from "react";
import type { LocalProject } from "../lib/project";
import { roomForScript, saveSharedRoom, scriptForRoom } from "../lib/script_registry";
import { randomRoomSecret } from "../lib/share_room";
import { DialogShell } from "./DialogShell";

// The room in the URL only when it belongs to this script, so sharing one script never joins
// another script's room; otherwise the script's own earlier room, or a new one.
const roomToShare = (projectId: string, linked: string | null) =>
  (linked && scriptForRoom(linked) === projectId ? linked : roomForScript(projectId)) ||
  randomRoomSecret();

/** Joins (or creates) the open script's collaboration room, puts it in the URL, and opens the dialog. */
export function useShareDraft(project: LocalProject | null, projectId: string) {
  const [shareOpen, setShareOpen] = useState(false);
  const share = () => {
    if (!project) return;
    const parameters = new URLSearchParams(location.hash.slice(1));
    const room = roomToShare(projectId, parameters.get("room"));
    saveSharedRoom(room, projectId);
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
