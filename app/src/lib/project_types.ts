import type { ScreenplayParagraph } from "./fdx";
import type { Signed } from "./identity";

export type AnnotationKind = "highlight" | "strikethrough" | "replace" | "comment";

export type Annotation = {
  id: string;
  paragraphId: string;
  kind: AnnotationKind;
  start: number;
  end: number;
  quote: string;
  body: string;
  replacement?: string;
  createdAt: string;
};

export type EditOperation = {
  id: string;
  kind:
    | "create"
    | "import"
    | "edit"
    | "insert"
    | "delete"
    | "move"
    | "type"
    | "annotate"
    | "resolve";
  paragraphId?: string;
  before?: string;
  after: string;
  changes?: TextDelta[];
  createdAt: string;
};

export type TextDelta = { index: number; deleteCount: number; insert: string };

export type Checkpoint = {
  id: string;
  parent: string | null;
  version?: string;
  kind: "auto" | "manual";
  message: string;
  stateHash: string;
  operationCount: number;
  state?: {
    paragraphs: ScreenplayParagraph[];
    annotations: Signed<Annotation>[];
  };
  createdAt: string;
};

export type ProjectSnapshot = {
  title: string;
  logline: string;
  genres: string[];
  paragraphs: ScreenplayParagraph[];
  annotations: Signed<Annotation>[];
  operations: Signed<EditOperation>[];
  checkpoints: Signed<Checkpoint>[];
  currentVersionId: string | null;
  hasUnsavedChanges: boolean;
  peers: number;
  connected: boolean;
  /** Whether the joined room reaches a signaling relay. */
  relay: RelayState;
  presences: CollaboratorPresence[];
  canUndo: boolean;
  canRedo: boolean;
};

export type RelayState = "connected" | "connecting" | "unreachable";

export type CollaboratorPresence = {
  clientId: number;
  author: { id: string; name: string; color: string };
  cursor?: { paragraphId: string; anchor: number; head: number };
  pointer?: { x: number; y: number };
};
