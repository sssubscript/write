import { useEffect, useState } from "react";
import type { DeviceIdentity } from "../lib/identity";
import { canDeleteAnnotation, type LocalProject, type ProjectSnapshot } from "../lib/project";
import { avatarUrlFor, shortId } from "./avatar";
import { HistoryFeed } from "./HistoryFeed";
import { TabButton } from "./TabButton";

type SidebarTab = "notes" | "history";
type SignedAnnotation = ProjectSnapshot["annotations"][number];

/** Re-verifies every signature whenever signed records are added. */
function useAudit(project: LocalProject | null, snapshot: ProjectSnapshot) {
  const [audit, setAudit] = useState({ valid: 0, total: 0 });
  // Re-run when operations, annotations or versions are added.
  useEffect(() => {
    if (!project) return;
    let active = true;
    void project.audit().then((result) => active && setAudit(result));
    return () => {
      active = false;
    };
  }, [
    project,
    snapshot.operations.length,
    snapshot.annotations.length,
    snapshot.checkpoints.length,
  ]);
  return audit;
}

function AuditStamp({ audit }: { audit: { valid: number; total: number } }) {
  return (
    <div className="audit-stamp">
      <span className={audit.total === audit.valid ? "verified" : "invalid"}>✓</span>
      <div>
        <strong>
          {audit.valid}/{audit.total} signatures verified
        </strong>
        <small>Ed25519 provenance audit</small>
      </div>
    </div>
  );
}

function NoteCard({
  entry,
  canRemove,
  onRemove,
}: {
  entry: SignedAnnotation;
  canRemove: boolean;
  onRemove: () => void;
}) {
  return (
    <article className={`note-card note-${entry.payload.kind}`}>
      <div className="note-head">
        <img
          className="note-avatar"
          src={avatarUrlFor(entry.author)}
          alt={`${entry.author.name} avatar`}
        />
        <div>
          <strong>{entry.author.name}</strong>
          <small>{entry.payload.kind} · signed</small>
        </div>
        <time>
          {new Date(entry.payload.createdAt).toLocaleTimeString([], {
            hour: "numeric",
            minute: "2-digit",
          })}
        </time>
        {canRemove && (
          <button className="note-remove" type="button" onClick={onRemove}>
            Remove
          </button>
        )}
      </div>
      <blockquote>{entry.payload.quote}</blockquote>
      {entry.payload.replacement && <p className="replacement">→ {entry.payload.replacement}</p>}
      {entry.payload.body && <p>{entry.payload.body}</p>}
      <code>{shortId(entry.signature)}</code>
    </article>
  );
}

function NotesFeed({
  annotations,
  readOnly,
  project,
  identity,
}: {
  annotations: SignedAnnotation[];
  readOnly: boolean;
  project: LocalProject | null;
  identity: DeviceIdentity | null;
}) {
  if (annotations.length === 0)
    return (
      <div className="empty-notes">
        <span>⌁</span>
        <strong>No notes on this draft</strong>
        <p>Select screenplay text, then choose a markup tool.</p>
      </div>
    );
  return [...annotations]
    .reverse()
    .map((entry) => (
      <NoteCard
        key={entry.payload.id}
        entry={entry}
        canRemove={!readOnly && canDeleteAnnotation(entry, identity?.id)}
        onRemove={() => void project?.deleteAnnotation(entry.payload.id)}
      />
    ));
}

export function ProvenancePanel(props: {
  project: LocalProject | null;
  snapshot: ProjectSnapshot;
  /** The notes to list: the previewed version's while previewing history, otherwise the live ones. */
  annotations: SignedAnnotation[];
  isHistoryPreview: boolean;
  identity: DeviceIdentity | null;
  history: Omit<React.ComponentProps<typeof HistoryFeed>, "snapshot">;
  onSaveVersion: () => void;
}) {
  const [activeTab, setActiveTab] = useState<SidebarTab>("notes");
  const audit = useAudit(props.project, props.snapshot);
  return (
    <aside className="provenance-panel">
      <div className="panel-tabs" role="tablist" aria-label="Draft activity">
        <TabButton
          tab="notes"
          activeTab={activeTab}
          onSelect={setActiveTab}
          label="Notes"
          count={props.annotations.length}
        />
        <TabButton
          tab="history"
          activeTab={activeTab}
          onSelect={setActiveTab}
          label="History"
          count={props.snapshot.checkpoints.length}
        />
      </div>
      <AuditStamp audit={audit} />
      <div className="provenance-feed">
        {activeTab === "notes" ? (
          <NotesFeed
            annotations={props.annotations}
            readOnly={props.isHistoryPreview}
            project={props.project}
            identity={props.identity}
          />
        ) : (
          <HistoryFeed snapshot={props.snapshot} {...props.history} />
        )}
      </div>
      <button className="checkpoint-button" type="button" onClick={props.onSaveVersion}>
        <span>＋</span> Save signed version
      </button>
    </aside>
  );
}
