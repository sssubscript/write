import {
  checkpointBranchDepth,
  checkpointIsBranched,
  checkpointVersion,
  type ProjectSnapshot,
} from "../lib/project";
import { checkpointMessage, findCheckpoint } from "../lib/project_versions";
import { shortId } from "./avatar";

type Checkpoint = ProjectSnapshot["checkpoints"][number];

/** Where a saved version came from, shown under it in the history list. */
export const historyCardCaption = (
  entry: Checkpoint,
  checkpoints: Checkpoint[],
  currentVersionId: string | null,
) => {
  if (entry.payload.id === currentVersionId) return "Current Saved Version";
  if (!entry.payload.state) return "Legacy Version · Not Previewable";
  if (!entry.payload.parent) return "Initial Version";
  const relation = checkpointIsBranched(entry, checkpoints) ? "Branched from" : "After";
  const parent = findCheckpoint(checkpoints, entry.payload.parent) || entry;
  return `${relation} ${checkpointVersion(parent, checkpoints)}`;
};

const historyCardKindLabel = (entry: Checkpoint) =>
  entry.payload.kind === "auto" ? "Saved automatically" : "Saved manually";

/** The "What changed?" message saved with a version, unless it is only a default. */
export const historyCardMessage = (entry: Checkpoint) => {
  const message = entry.payload.message?.trim();
  const defaults = [historyCardKindLabel(entry), checkpointMessage("", entry.payload.kind)];
  return message && !defaults.includes(message) ? message : null;
};

const historyCardClassName = (
  entry: Checkpoint,
  currentVersionId: string | null,
  previewCommitId: string | null,
) =>
  `history-card${entry.payload.id === currentVersionId ? " is-current" : ""}${entry.payload.id === previewCommitId ? " is-preview" : ""}`;

function HistoryCard({
  entry,
  checkpoints,
  currentVersionId,
  previewCommitId,
  onPreview,
}: {
  entry: Checkpoint;
  checkpoints: Checkpoint[];
  currentVersionId: string | null;
  previewCommitId: string | null;
  onPreview: (commitId: string) => void;
}) {
  const branchDepth = Math.min(3, checkpointBranchDepth(entry.payload.id, checkpoints));
  const message = historyCardMessage(entry);
  return (
    <button
      className={historyCardClassName(entry, currentVersionId, previewCommitId)}
      type="button"
      style={{ marginLeft: `${branchDepth * 10}px` }}
      disabled={!entry.payload.state}
      onClick={() => onPreview(entry.payload.id)}
    >
      <strong>{checkpointVersion(entry, checkpoints)}</strong>
      <time>
        {new Date(entry.payload.createdAt).toLocaleString([], {
          dateStyle: "medium",
          timeStyle: "short",
        })}
      </time>
      {message && <span className="history-card__message">{message}</span>}
      <p>
        {historyCardKindLabel(entry)} · {entry.payload.operationCount} signed changes
      </p>
      <small>{historyCardCaption(entry, checkpoints, currentVersionId)}</small>
      <code>{shortId(entry.payload.stateHash)}</code>
    </button>
  );
}

function WorkingVersionCard({
  workingVersionLabel,
  basedOn,
}: {
  workingVersionLabel: string;
  basedOn: string | null;
}) {
  return (
    <div className="history-card is-current history-card--working">
      <strong>{workingVersionLabel}</strong>
      <time>Current Working Version</time>
      <p>Unsaved Changes · Saves Automatically After You Pause</p>
      <small>{basedOn ? `Based on ${basedOn}` : "Initial Version"}</small>
    </div>
  );
}

export function HistoryFeed({
  snapshot,
  historyEntries,
  previewCommitId,
  workingVersionLabel,
  basedOnLabel,
  onPreview,
}: {
  snapshot: Pick<ProjectSnapshot, "checkpoints" | "hasUnsavedChanges" | "currentVersionId">;
  historyEntries: Checkpoint[];
  previewCommitId: string | null;
  workingVersionLabel: string;
  basedOnLabel: string | null;
  onPreview: (commitId: string) => void;
}) {
  if (snapshot.checkpoints.length === 0 && !snapshot.hasUnsavedChanges)
    return (
      <div className="empty-notes">
        <span>⌁</span>
        <strong>No saved versions yet</strong>
        <p>Pause for 10 seconds to save automatically, or save a signed version now.</p>
      </div>
    );
  return (
    <>
      {snapshot.hasUnsavedChanges && (
        <WorkingVersionCard workingVersionLabel={workingVersionLabel} basedOn={basedOnLabel} />
      )}
      {historyEntries.map((entry) => (
        <HistoryCard
          key={entry.payload.id}
          entry={entry}
          checkpoints={snapshot.checkpoints}
          currentVersionId={snapshot.currentVersionId}
          previewCommitId={previewCommitId}
          onPreview={onPreview}
        />
      ))}
    </>
  );
}
