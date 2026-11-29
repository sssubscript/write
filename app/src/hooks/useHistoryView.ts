import { useMemo } from "react";
import {
  checkpointVersion,
  type LocalProject,
  nextVersionLabel,
  type ProjectSnapshot,
} from "../lib/project";
import { findCheckpoint } from "../lib/project_versions";

type Checkpoints = ProjectSnapshot["checkpoints"];

const sortHistory = (checkpoints: Checkpoints, currentVersionId: string | null) =>
  [...checkpoints].sort((left, right) => {
    if (left.payload.id === currentVersionId) return -1;
    if (right.payload.id === currentVersionId) return 1;
    return right.payload.createdAt.localeCompare(left.payload.createdAt);
  });

const versionLabels = (snapshot: ProjectSnapshot) => {
  const currentVersion = findCheckpoint(snapshot.checkpoints, snapshot.currentVersionId) ?? null;
  const currentLabel = currentVersion
    ? checkpointVersion(currentVersion, snapshot.checkpoints)
    : null;
  const workingVersionLabel = snapshot.hasUnsavedChanges
    ? nextVersionLabel(
        currentLabel,
        snapshot.checkpoints.map((entry) => checkpointVersion(entry, snapshot.checkpoints)),
      )
    : currentLabel || "v0";
  return { currentVersion, currentVersionLabel: currentLabel || "v0", workingVersionLabel };
};

/**
 * Saved versions of the open script and the version being previewed, if any. While previewing,
 * the editor shows that version's paragraphs and annotations instead of the live document.
 */
export function useHistoryView(
  snapshot: ProjectSnapshot,
  project: LocalProject | null,
  previewCommitId: string | null,
  setPreviewCommitId: (commitId: string | null) => void,
) {
  const previewCommit = useMemo(
    () => findCheckpoint(snapshot.checkpoints, previewCommitId) || null,
    [previewCommitId, snapshot.checkpoints],
  );
  const historyEntries = useMemo(
    () => sortHistory(snapshot.checkpoints, snapshot.currentVersionId),
    [snapshot.checkpoints, snapshot.currentVersionId],
  );

  const previewHistoryEntry = async (commitId: string) => {
    if (!project) return;
    await project.saveWorkingCopy("Saved before viewing history");
    const currentVersionId = project.snapshot().currentVersionId;
    setPreviewCommitId(commitId === currentVersionId ? null : commitId);
  };

  return {
    previewCommit,
    isHistoryPreview: Boolean(previewCommit),
    viewedParagraphs: previewCommit?.payload.state?.paragraphs || snapshot.paragraphs,
    viewedAnnotations: previewCommit?.payload.state?.annotations || snapshot.annotations,
    historyEntries,
    previewHistoryEntry,
    ...versionLabels(snapshot),
  };
}
