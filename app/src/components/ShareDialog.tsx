import { useState } from "react";
import type { LocalProject } from "../lib/project";
import { roomForScript, saveSharedRoom, scriptForRoom } from "../lib/script_registry";
import { DialogShell } from "./DialogShell";

const randomRoom = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
};

// The room in the URL only when it belongs to this script, so sharing one script never joins
// another script's room; otherwise the script's own earlier room, or a new one.
const roomToShare = (projectId: string, linked: string | null) =>
  (linked && scriptForRoom(linked) === projectId ? linked : roomForScript(projectId)) ||
  randomRoom();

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
