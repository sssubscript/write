import type { Signed } from "./identity";
import type { Checkpoint } from "./project_types";

export const shouldCreateVersion = (
  kind: Checkpoint["kind"],
  currentStateHash: string,
  currentStateHashAtVersion?: string,
) => kind === "manual" || currentStateHash !== currentStateHashAtVersion;

const parseVersion = (version: string) => {
  const match = /^v(\d+)(?:\.(\d+))?$/.exec(version);
  return match ? { primary: Number(match[1]), branch: match[2] ? Number(match[2]) : null } : null;
};

export const nextVersionLabel = (currentVersion: string | null, savedVersions: string[]) => {
  if (!currentVersion) return "v0";
  const current = parseVersion(currentVersion);
  if (!current) return "v0";
  const parsedVersions = savedVersions.map(parseVersion).filter((version) => version !== null);

  if (current.branch !== null) {
    const nextBranch =
      Math.max(
        -1,
        ...parsedVersions
          .filter((version) => version.primary === current.primary && version.branch !== null)
          .map((version) => version.branch as number),
      ) + 1;
    return `v${current.primary}.${nextBranch}`;
  }

  const latestPrimary = Math.max(-1, ...parsedVersions.map((version) => version.primary));
  if (current.primary === latestPrimary) return `v${latestPrimary + 1}`;
  const nextBranch =
    Math.max(
      -1,
      ...parsedVersions
        .filter((version) => version.primary === current.primary && version.branch !== null)
        .map((version) => version.branch as number),
    ) + 1;
  return `v${current.primary}.${nextBranch}`;
};

const nextMainLineLabel = (labels: string[]) =>
  `v${Math.max(-1, ...labels.map((label) => parseVersion(label)?.primary ?? -1)) + 1}`;

/** The label a version was saved with, or its position for versions saved before labels. */
const storedLabel = (checkpoint: Signed<Checkpoint>, index: number) =>
  checkpoint.payload.version || `v${index}`;

const labelCache = new WeakMap<Signed<Checkpoint>[], Map<string, string>>();

/**
 * Every version's label, by id. Two writers saving at the same moment, or a writer saving while
 * offline, can each label a version with the same number before seeing the other's. The first
 * version in the shared list keeps the number, and each later one is numbered as if it had been
 * saved after seeing the others: from its parent, usually as a branch. Every writer's list is in
 * the same order once synced, so every writer shows the same labels.
 */
export const versionLabels = (checkpoints: Signed<Checkpoint>[]) => {
  const cached = labelCache.get(checkpoints);
  if (cached) return cached;
  const labels = new Map<string, string>();
  const claimed = new Set<string>();
  const duplicates = new Set<string>();
  checkpoints.forEach((entry, index) => {
    const label = storedLabel(entry, index);
    if (claimed.has(label)) duplicates.add(entry.payload.id);
    else claimed.add(label);
  });
  const used = new Set(claimed);
  checkpoints.forEach((entry, index) => {
    if (!duplicates.has(entry.payload.id)) {
      labels.set(entry.payload.id, storedLabel(entry, index));
      return;
    }
    const parentLabel = (entry.payload.parent && labels.get(entry.payload.parent)) || null;
    let label = nextVersionLabel(parentLabel, [...used]);
    if (used.has(label)) label = nextMainLineLabel([...used]);
    used.add(label);
    labels.set(entry.payload.id, label);
  });
  labelCache.set(checkpoints, labels);
  return labels;
};

export const checkpointVersion = (
  checkpoint: Signed<Checkpoint>,
  checkpoints: Signed<Checkpoint>[],
) =>
  versionLabels(checkpoints).get(checkpoint.payload.id) || storedLabel(checkpoint, 0);

export const checkpointBranchDepth = (checkpointId: string, checkpoints: Signed<Checkpoint>[]) => {
  const checkpoint = checkpoints.find((entry) => entry.payload.id === checkpointId);
  return checkpoint && checkpointVersion(checkpoint, checkpoints).includes(".") ? 1 : 0;
};

export const checkpointIsBranched = (
  checkpoint: Signed<Checkpoint>,
  checkpoints: Signed<Checkpoint>[],
) => checkpointVersion(checkpoint, checkpoints).includes(".");

export const findCheckpoint = (checkpoints: Signed<Checkpoint>[], checkpointId: string | null) =>
  checkpointId ? checkpoints.find((entry) => entry.payload.id === checkpointId) : undefined;

export const checkpointMessage = (message: string, kind: Checkpoint["kind"]) =>
  message.trim() || (kind === "auto" ? "Saved automatically" : "Saved version");

/** The checked-out version id, reading the legacy `headCommitId` key for older documents. */
export const currentVersionIdOf = (meta: { get(key: string): string | undefined }) =>
  meta.get("currentVersionId") || meta.get("headCommitId") || null;

/** A new version of the script after `current`, labelled after the versions already saved. */
export const newCheckpoint = (
  checkpoints: Signed<Checkpoint>[],
  current: Signed<Checkpoint> | undefined,
  details: Omit<Checkpoint, "id" | "version" | "createdAt">,
): Checkpoint => ({
  id: crypto.randomUUID(),
  parent: details.parent,
  version: nextVersionLabel(
    current ? checkpointVersion(current, checkpoints) : null,
    checkpoints.map((entry) => checkpointVersion(entry, checkpoints)),
  ),
  kind: details.kind,
  message: checkpointMessage(details.message, details.kind),
  stateHash: details.stateHash,
  operationCount: details.operationCount,
  state: details.state,
  createdAt: new Date().toISOString(),
});
