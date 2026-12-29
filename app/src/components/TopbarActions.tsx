import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useRef } from "react";
import { avatarInitial } from "../lib/avatar_initial";
import type { ProjectSnapshot } from "../lib/project";
import { startSignIn } from "../lib/sign_in_return";

function PanelCollapseIcon({ side, collapsed }: { side: "left" | "right"; collapsed: boolean }) {
  const pointsLeft = side === "left" ? !collapsed : collapsed;

  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <rect x="2.5" y="3" width="15" height="14" rx="2" />
      <path d={side === "left" ? "M7.5 3v14" : "M12.5 3v14"} />
      <path d={pointsLeft ? "m12 7-3 3 3 3" : "m8 7 3 3-3 3"} />
    </svg>
  );
}

export function PanelToggleButton({
  side,
  collapsed,
  onToggle,
}: {
  side: "left" | "right";
  collapsed: boolean;
  onToggle: () => void;
}) {
  const label = `${collapsed ? "Show" : "Hide"} ${side} panel`;
  const sideClass = side === "right" ? " panel-visibility-button-right" : "";
  return (
    <button
      className={`quiet-button panel-visibility-button${sideClass}${collapsed ? " is-active" : ""}`}
      type="button"
      onClick={onToggle}
      aria-pressed={collapsed}
      aria-label={label}
      title={label}
    >
      <PanelCollapseIcon side={side} collapsed={collapsed} />
    </button>
  );
}

/**
 * The room's connection state. Peers already reached directly keep the room counted even when the
 * relay drops; until then, an unreachable relay is shown so nobody mistakes it for an empty room.
 */
function ConnectionStatus({
  snapshot,
}: {
  snapshot: Pick<ProjectSnapshot, "peers" | "connected" | "relay">;
}) {
  if (!snapshot.connected) {
    return (
      <span className="connection">
        <i /> Local only
      </span>
    );
  }
  if (snapshot.relay === "connected" || snapshot.peers > 0) {
    return (
      <span className="connection is-connected">
        <i /> {snapshot.peers + 1} in room
      </span>
    );
  }
  if (snapshot.relay === "unreachable") {
    return (
      <span
        className="connection is-unreachable"
        title="Can't reach a signaling relay. Collaborators can't join until one is reachable; this draft keeps saving locally."
      >
        <i /> Can't reach relay
      </span>
    );
  }
  return (
    <span className="connection">
      <i /> Connecting…
    </span>
  );
}

export function PresenceSummary({
  snapshot,
}: {
  snapshot: Pick<ProjectSnapshot, "peers" | "presences" | "connected" | "relay">;
}) {
  return (
    <>
      <span className="presence-stack" aria-label={`${snapshot.peers} collaborators present`}>
        {snapshot.presences.slice(0, 3).map((presence) => (
          <i
            key={presence.clientId}
            style={{ background: presence.author.color }}
            title={presence.author.name}
          >
            {avatarInitial(presence.author.name)}
          </i>
        ))}
      </span>
      <ConnectionStatus snapshot={snapshot} />
    </>
  );
}

/** A hidden Final Draft file picker, opened by Import FDX in the top bar or the Document menu. */
export function useFdxPicker(onImport: (file: File) => void) {
  const inputRef = useRef<HTMLInputElement>(null);
  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    if (file) onImport(file);
    event.currentTarget.value = "";
  };
  return {
    open: () => inputRef.current?.click(),
    input: (
      <input
        ref={inputRef}
        hidden
        type="file"
        accept=".fdx,application/xml,text/xml"
        onChange={handleChange}
      />
    ),
  };
}

export function ImportButton({ onClick }: { onClick: () => void }) {
  return (
    <button className="quiet-button import-button" type="button" onClick={onClick}>
      Import FDX
    </button>
  );
}

export function DocumentMenu({
  portalRoot,
  onExportFile,
  onExportArchive,
  onSaveVersion,
  onImport,
  onShare,
}: {
  portalRoot: HTMLElement | null;
  onExportFile: () => void;
  onExportArchive: () => void;
  onSaveVersion: () => void;
  /** Adds Import FDX to the menu, for phone widths where its top-bar button is hidden. */
  onImport?: () => void;
  /** Adds Share draft to the menu, for narrow phones where its top-bar button is hidden. */
  onShare?: () => void;
}) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button className="quiet-button icon-button" type="button" aria-label="Document menu">
          •••
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal container={portalRoot}>
        <DropdownMenu.Content className="menu" align="end">
          {onShare && (
            <DropdownMenu.Item className="menu-item" onSelect={onShare}>
              Share draft
            </DropdownMenu.Item>
          )}
          {onImport && (
            <DropdownMenu.Item className="menu-item" onSelect={onImport}>
              Import FDX
            </DropdownMenu.Item>
          )}
          <DropdownMenu.Item className="menu-item" onSelect={onExportFile}>
            Export Final Draft
          </DropdownMenu.Item>
          <DropdownMenu.Item className="menu-item" onSelect={onExportArchive}>
            Export signed archive
          </DropdownMenu.Item>
          <DropdownMenu.Item className="menu-item" onSelect={onSaveVersion}>
            Save version
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

const opensElsewhere = (event: React.MouseEvent) =>
  event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;

function FeedbackSignInLink({ signInUrl }: { signInUrl: string }) {
  return (
    <a
      className="feedback-sign-in"
      href={signInUrl}
      onClick={(event) => {
        // This page stays open when the link opens in another tab, so there is nothing to keep.
        if (opensElsewhere(event)) return;
        event.preventDefault();
        startSignIn(signInUrl);
      }}
    >
      Sign in
    </a>
  );
}

export function TransferStatus({
  subscriptEnabled,
  feedbackStatus,
  feedbackError,
  importError,
  onGetFeedback,
}: {
  subscriptEnabled: boolean;
  feedbackStatus: "idle" | "uploading" | "error";
  feedbackError: { message: string; signInUrl?: string } | null;
  importError: string | null;
  onGetFeedback: () => void;
}) {
  const uploading = feedbackStatus === "uploading";
  return (
    <>
      {subscriptEnabled && (
        <button
          className="feedback-button"
          type="button"
          onClick={onGetFeedback}
          disabled={uploading}
        >
          <span className="feedback-button-label">{uploading ? "Uploading…" : "Get Feedback"}</span>
        </button>
      )}
      {feedbackStatus === "error" && (
        <span className="feedback-error" role="status">
          {feedbackError?.message || "Upload failed. Try again."}
          {feedbackError?.signInUrl && <FeedbackSignInLink signInUrl={feedbackError.signInUrl} />}
        </span>
      )}
      {importError && (
        <span className="feedback-error import-error" role="alert">
          {importError}
        </span>
      )}
    </>
  );
}
