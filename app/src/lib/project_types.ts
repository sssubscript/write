import type { RevisionSets, ScreenplayParagraph, TextStyle } from "./fdx";
import type { TitlePageLine } from "./fdx_title_page";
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

/**
 * Where an edit moved or re-quoted another writer's note, signed by the writer whose edit moved
 * it. The note keeps its own author's signed entry, so moving it never changes who wrote it.
 */
export type AnnotationAnchor = {
  annotationId: string;
  /** The paragraph the note moved to when joining paragraphs moved its text there (#403). */
  paragraphId?: string;
  start: number;
  end: number;
  quote: string;
  createdAt: string;
};

/** A note as stored: its author's signed entry, plus where later edits moved it. */
export type AnnotationEntry = Signed<Annotation> & { anchor?: Signed<AnnotationAnchor> };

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
    | "dual"
    | "style"
    | "annotate"
    | "resolve";
  paragraphId?: string;
  before?: string;
  after: string;
  changes?: TextDelta[];
  /** For a `style` operation, the range of the paragraph's text and the style turned on or off. */
  style?: StyleChange;
  createdAt: string;
};

export type StyleChange = { start: number; end: number; style: TextStyle; on: boolean };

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
    annotations: AnnotationEntry[];
  };
  createdAt: string;
};

export type ProjectSnapshot = {
  title: string;
  logline: string;
  genres: string[];
  /** Title page text an FDX import kept after its title, written back on export. */
  titlePage: TitlePageLine[];
  paragraphs: ScreenplayParagraph[];
  /** The Final Draft revision sets the script was imported with, exported back with it. */
  revisions?: RevisionSets | null;
  annotations: AnnotationEntry[];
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
  /** The version a collaborator checked out with Edit from here, until dismissed. */
  collaboratorRestore: string | null;
  /** Counts collaborators' changes to the paragraphs, so the editor can tell them from its own. */
  remoteParagraphChanges: number;
};

export type RelayState = "connected" | "connecting" | "unreachable";

export type CollaboratorPresence = {
  clientId: number;
  author: { id: string; name: string; color: string };
  cursor?: { paragraphId: string; anchor: number; head: number };
  /** Where the pointer is, as fractions of the page it is over; `page` is that page's index. */
  pointer?: { x: number; y: number; page?: number };
};
