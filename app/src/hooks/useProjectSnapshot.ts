import { useSyncExternalStore } from "react";
import type { LocalProject, ProjectSnapshot } from "../lib/project";

export const emptySnapshot: ProjectSnapshot = {
  title: "Opening local draft…",
  logline: "",
  genres: [],
  titlePage: [],
  paragraphs: [],
  annotations: [],
  operations: [],
  checkpoints: [],
  currentVersionId: null,
  hasUnsavedChanges: false,
  peers: 0,
  connected: false,
  relay: "connecting",
  presences: [],
  canUndo: false,
  canRedo: false,
  collaboratorRestore: null,
  remoteParagraphChanges: 0,
};

const noSubscription = () => () => undefined;
const readEmptySnapshot = () => emptySnapshot;

export function useProjectSnapshot(project: LocalProject | null) {
  return useSyncExternalStore(
    project?.subscribe || noSubscription,
    project?.snapshot || readEmptySnapshot,
    readEmptySnapshot,
  );
}
