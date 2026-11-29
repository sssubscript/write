import { WebrtcProvider } from "y-webrtc";
import * as Y from "yjs";
import { transformAnnotations } from "./annotation_ranges";
import { signalingUrls, type WriteConfig } from "./config";
import type { ScreenplayParagraph } from "./fdx";
import { blankParagraph } from "./fdx";
import type { DeviceIdentity, Signed } from "./identity";
import { digest, sign as signPayload, verify } from "./identity";
import { ResilientIndexeddbPersistence } from "./persistence";
import {
  annotationsChangedByEdit,
  canDeleteAnnotation,
  removeParagraphAnnotations,
} from "./project_annotations";
import {
  committableEdit,
  mapParagraph,
  migrateParagraphTextToYText,
  paragraphText,
  parseStoredGenres,
  readParagraph,
  reorderSceneParagraphs,
  updateYText,
} from "./project_document";
import { iceServersFor, presenceColor, remotePresencesFrom } from "./project_presence";
import type {
  Annotation,
  Checkpoint,
  CollaboratorPresence,
  EditOperation,
  ProjectSnapshot,
  TextDelta,
} from "./project_types";
import {
  checkpointMessage,
  checkpointVersion,
  currentVersionIdOf,
  findCheckpoint,
  nextVersionLabel,
  shouldCreateVersion,
} from "./project_versions";

export { canDeleteAnnotation } from "./project_annotations";
export {
  parseStoredGenres,
  reorderSceneParagraphs,
  updateYText,
} from "./project_document";
export type {
  Annotation,
  AnnotationKind,
  Checkpoint,
  CollaboratorPresence,
  EditOperation,
  ProjectSnapshot,
  TextDelta,
} from "./project_types";
export {
  checkpointBranchDepth,
  checkpointIsBranched,
  checkpointVersion,
  nextVersionLabel,
  shouldCreateVersion,
} from "./project_versions";

const localOrigin = Symbol("signed-local-edit");

const openingProjects = new Map<string, Promise<LocalProject>>();

export class LocalProject {
  readonly doc = new Y.Doc();
  readonly persistence: ResilientIndexeddbPersistence;
  private readonly meta = this.doc.getMap<string>("meta");
  private readonly paragraphStore = this.doc.getArray<Y.Map<unknown>>("paragraphs");
  private readonly annotationStore = this.doc.getArray<Signed<Annotation>>("annotations");
  private readonly operationStore = this.doc.getArray<Signed<EditOperation>>("operations");
  private readonly checkpointStore = this.doc.getArray<Signed<Checkpoint>>("checkpoints");
  private readonly undoManager = new Y.UndoManager([this.paragraphStore, this.annotationStore], {
    trackedOrigins: new Set([localOrigin]),
    captureTimeout: 500,
  });
  private listeners = new Set<() => void>();
  private provider: WebrtcProvider | null = null;
  private peerCount = 0;
  private snapshotCache: ProjectSnapshot | null = null;
  private pendingEditBefore = new Map<string, string>();
  private pendingEditAfter = new Map<string, string>();
  private pendingEditChanges = new Map<string, TextDelta[]>();
  private editTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private committingEdits = new Map<string, Promise<void>>();
  private idleCommitTimer: ReturnType<typeof setTimeout> | null = null;
  private hasUnsavedChanges = false;

  private sign = <T>(payload: T) => signPayload(this.identity, payload, this.config);

  private constructor(
    readonly identity: DeviceIdentity,
    projectId: string,
    private readonly config: WriteConfig,
  ) {
    this.persistence = new ResilientIndexeddbPersistence(`subscript-editor-${projectId}`, this.doc);
    this.doc.on("update", this.emit);
    this.undoManager.on("stack-item-added", this.emit);
    this.undoManager.on("stack-item-popped", this.emit);
    this.undoManager.on("stack-cleared", this.emit);
  }

  static async open(
    identity: DeviceIdentity,
    config: WriteConfig,
    projectId = "local-draft",
    initialTitle = "Untitled screenplay",
    initialParagraphs?: ScreenplayParagraph[],
  ) {
    // Opening the same empty project twice (e.g. a StrictMode double effect) would create two
    // blank documents that merge in IndexedDB, so each open waits for the previous one to finish.
    const previous = openingProjects.get(projectId);
    const opening = (previous?.catch(() => undefined) ?? Promise.resolve()).then(async () => {
      const project = new LocalProject(identity, projectId, config);
      await project.persistence.whenSynced;
      project.migrateParagraphText();
      if (project.paragraphStore.length === 0) {
        if (initialParagraphs?.length)
          await project.replaceDocument(initialTitle, initialParagraphs);
        else project.createDocument(initialTitle);
      }
      return project;
    });
    openingProjects.set(projectId, opening);
    try {
      return await opening;
    } finally {
      if (openingProjects.get(projectId) === opening) openingProjects.delete(projectId);
    }
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private migrateParagraphText() {
    this.doc.transact(() => {
      for (const paragraph of this.paragraphStore) migrateParagraphTextToYText(paragraph);
    }, localOrigin);
  }

  private emit = () => {
    this.snapshotCache = null;
    for (const listener of this.listeners) listener();
  };

  snapshot = (): ProjectSnapshot => {
    if (!this.snapshotCache) {
      this.snapshotCache = {
        title: this.meta.get("title") || "Untitled screenplay",
        logline: this.meta.get("logline") || "",
        genres: parseStoredGenres(this.meta.get("genres")),
        paragraphs: this.paragraphStore.map(readParagraph),
        annotations: this.annotationStore.toArray(),
        operations: this.operationStore.toArray(),
        checkpoints: this.checkpointStore.toArray(),
        currentVersionId: currentVersionIdOf(this.meta),
        hasUnsavedChanges: this.hasUnsavedChanges || this.checkpointStore.length === 0,
        peers: this.peerCount,
        connected: Boolean(this.provider?.connected),
        presences: this.remotePresences(),
        canUndo: this.undoManager.undoStack.length > 0,
        canRedo: this.undoManager.redoStack.length > 0,
      };
    }
    return this.snapshotCache;
  };

  async replaceDocument(
    title: string,
    paragraphs: ScreenplayParagraph[],
    kind: "create" | "import" = "import",
  ) {
    const documentId = crypto.randomUUID();
    const operation = await this.sign({
      id: crypto.randomUUID(),
      kind,
      after: await digest(paragraphs),
      createdAt: new Date().toISOString(),
    } satisfies EditOperation);
    this.doc.transact(() => {
      this.meta.set("title", title);
      this.meta.delete("logline");
      this.meta.delete("genres");
      this.meta.set("owner", this.identity.id);
      this.meta.set("documentId", documentId);
      this.paragraphStore.delete(0, this.paragraphStore.length);
      this.annotationStore.delete(0, this.annotationStore.length);
      this.operationStore.delete(0, this.operationStore.length);
      this.checkpointStore.delete(0, this.checkpointStore.length);
      this.meta.delete("currentVersionId");
      this.meta.delete("headCommitId");
      this.paragraphStore.push(paragraphs.map(mapParagraph));
      this.operationStore.push([operation]);
    }, localOrigin);
    this.undoManager.clear();
    this.markActivity();
  }

  createDocument(title: string) {
    const paragraph = blankParagraph();
    const paragraphs = [paragraph];
    const documentId = crypto.randomUUID();
    this.doc.transact(() => {
      this.meta.set("title", title.trim() || "Untitled screenplay");
      this.meta.delete("logline");
      this.meta.delete("genres");
      this.meta.set("owner", this.identity.id);
      this.meta.set("documentId", documentId);
      this.paragraphStore.delete(0, this.paragraphStore.length);
      this.annotationStore.delete(0, this.annotationStore.length);
      this.operationStore.delete(0, this.operationStore.length);
      this.checkpointStore.delete(0, this.checkpointStore.length);
      this.meta.delete("currentVersionId");
      this.meta.delete("headCommitId");
      this.paragraphStore.push(paragraphs.map(mapParagraph));
    }, localOrigin);
    this.undoManager.clear();
    void this.signCreatedDocument(documentId, paragraphs);
    this.markActivity();
    return paragraph.id;
  }

  updateTitle(title: string) {
    this.doc.transact(() => {
      this.meta.set("title", title.trim() || "Untitled screenplay");
    }, localOrigin);
    this.markActivity({ contentChanged: false });
  }

  updateDetails(logline: string, genres: string[]) {
    this.doc.transact(() => {
      this.meta.set("logline", logline.trim());
      this.meta.set("genres", JSON.stringify(genres));
    }, localOrigin);
    this.markActivity({ contentChanged: false });
  }

  private async signCreatedDocument(documentId: string, paragraphs: ScreenplayParagraph[]) {
    const operation = await this.sign({
      id: crypto.randomUUID(),
      kind: "create",
      after: await digest(paragraphs),
      createdAt: new Date().toISOString(),
    } satisfies EditOperation);
    if (this.meta.get("documentId") !== documentId) return;
    this.doc.transact(() => this.operationStore.push([operation]), localOrigin);
  }

  updateParagraph(id: string, text: string) {
    const paragraph = this.paragraphStore.toArray().find((candidate) => candidate.get("id") === id);
    if (!paragraph || paragraphText(paragraph) === text) return;
    if (!this.pendingEditBefore.has(id)) this.pendingEditBefore.set(id, paragraphText(paragraph));
    let change: TextDelta | null = null;
    this.doc.transact(() => {
      const sharedText = paragraph.get("text");
      if (sharedText instanceof Y.Text) change = updateYText(sharedText, text);
    }, localOrigin);
    if (!change) return;
    this.pendingEditAfter.set(id, text);
    this.pendingEditChanges.set(id, [...(this.pendingEditChanges.get(id) || []), change]);
    const previousTimer = this.editTimers.get(id);
    if (previousTimer) clearTimeout(previousTimer);
    this.editTimers.set(
      id,
      setTimeout(() => void this.commitParagraph(id), 400),
    );
    this.markActivity();
  }

  undo() {
    if (!this.undoManager.undoStack.length) return false;
    this.discardPendingEdits();
    this.undoManager.undo();
    this.markActivity();
    return true;
  }

  redo() {
    if (!this.undoManager.redoStack.length) return false;
    this.discardPendingEdits();
    this.undoManager.redo();
    this.markActivity();
    return true;
  }

  async flushPendingEdits() {
    while (this.editTimers.size || this.committingEdits.size) {
      const pending = [...this.editTimers.keys()].map((id) => this.commitParagraph(id));
      await Promise.all([...pending, ...this.committingEdits.values()]);
    }
  }

  async commitParagraph(id: string) {
    const inFlight = this.committingEdits.get(id);
    if (inFlight) return inFlight;
    const commit = this.commitParagraphNow(id);
    this.committingEdits.set(id, commit);
    try {
      await commit;
    } finally {
      this.committingEdits.delete(id);
    }
  }

  private async commitParagraphNow(id: string) {
    const paragraph = this.paragraphStore.toArray().find((candidate) => candidate.get("id") === id);
    const beforeText = this.pendingEditBefore.get(id);
    const afterText = this.pendingEditAfter.get(id);
    const changes = this.pendingEditChanges.get(id);
    const timer = this.editTimers.get(id);
    if (timer) clearTimeout(timer);
    this.editTimers.delete(id);
    this.pendingEditBefore.delete(id);
    this.pendingEditAfter.delete(id);
    this.pendingEditChanges.delete(id);
    const edit = committableEdit(beforeText, afterText, changes);
    if (!paragraph || !edit) return;
    const operation = await this.sign({
      id: crypto.randomUUID(),
      kind: "edit",
      paragraphId: id,
      before: await digest(edit.before),
      after: await digest(edit.after),
      changes: edit.changes,
      createdAt: new Date().toISOString(),
    } satisfies EditOperation);
    const currentAnnotations = this.annotationStore
      .toArray()
      .filter((annotation) => annotation.payload.paragraphId === id);
    const nextAnnotations = transformAnnotations(
      currentAnnotations.map((annotation) => annotation.payload),
      edit.changes,
      edit.after,
    );
    const changedAnnotationIds = annotationsChangedByEdit(currentAnnotations, nextAnnotations);
    const resignedAnnotations = await Promise.all(
      nextAnnotations.map(async (annotation) =>
        changedAnnotationIds.has(annotation.id)
          ? this.sign(annotation)
          : currentAnnotations.find((entry) => entry.payload.id === annotation.id)!,
      ),
    );
    this.doc.transact(() => this.operationStore.push([operation]), localOrigin);
    if (!changedAnnotationIds.size) return;
    this.doc.transact(() => {
      const retained = this.annotationStore
        .toArray()
        .filter((annotation) => annotation.payload.paragraphId !== id);
      this.annotationStore.delete(0, this.annotationStore.length);
      this.annotationStore.push([...retained, ...resignedAnnotations]);
    }, localOrigin);
    this.undoManager.stopCapturing();
    this.markActivity();
  }

  async insertParagraph(afterId: string, type: ScreenplayParagraph["type"]) {
    const paragraphs = this.paragraphStore.toArray();
    const afterIndex = paragraphs.findIndex((paragraph) => paragraph.get("id") === afterId);
    return this.insertEmptyParagraph(
      afterIndex < 0 ? paragraphs.length : afterIndex + 1,
      type,
      (paragraph) => ({ afterId, paragraph }),
    );
  }

  /** Inserts an empty paragraph directly before `beforeId`, or at the end if it is missing. */
  async insertParagraphBefore(beforeId: string, type: ScreenplayParagraph["type"]) {
    const paragraphs = this.paragraphStore.toArray();
    const beforeIndex = paragraphs.findIndex((paragraph) => paragraph.get("id") === beforeId);
    return this.insertEmptyParagraph(
      beforeIndex < 0 ? paragraphs.length : beforeIndex,
      type,
      (paragraph) => ({ beforeId, paragraph }),
    );
  }

  private async insertEmptyParagraph(
    index: number,
    type: ScreenplayParagraph["type"],
    placement: (paragraph: ScreenplayParagraph) => unknown,
  ) {
    const paragraph: ScreenplayParagraph = { id: crypto.randomUUID(), type, text: "" };
    const operation = await this.sign({
      id: crypto.randomUUID(),
      kind: "insert",
      paragraphId: paragraph.id,
      after: await digest(placement(paragraph)),
      createdAt: new Date().toISOString(),
    } satisfies EditOperation);
    this.doc.transact(() => {
      this.paragraphStore.insert(index, [mapParagraph(paragraph)]);
      this.operationStore.push([operation]);
    }, localOrigin);
    this.undoManager.stopCapturing();
    this.markActivity();
    return paragraph.id;
  }

  async moveScene(sceneId: string, beforeSceneId: string | null) {
    const current = this.paragraphStore.toArray().map((paragraph) => ({
      id: String(paragraph.get("id")),
      type: String(paragraph.get("type")) as ScreenplayParagraph["type"],
      text: paragraphText(paragraph),
    }));
    const reordered = reorderSceneParagraphs(current, sceneId, beforeSceneId);
    if (reordered === current) return false;

    const operation = await this.sign({
      id: crypto.randomUUID(),
      kind: "move",
      paragraphId: sceneId,
      before: await digest(current.map((paragraph) => paragraph.id)),
      after: await digest(reordered.map((paragraph) => paragraph.id)),
      createdAt: new Date().toISOString(),
    } satisfies EditOperation);
    this.doc.transact(() => {
      this.paragraphStore.delete(0, this.paragraphStore.length);
      this.paragraphStore.push(reordered.map(mapParagraph));
      this.operationStore.push([operation]);
    }, localOrigin);
    this.undoManager.stopCapturing();
    this.markActivity();
    return true;
  }

  async deleteParagraph(id: string) {
    if (this.paragraphStore.length <= 1) return null;
    const paragraphs = this.paragraphStore.toArray();
    const index = paragraphs.findIndex((paragraph) => paragraph.get("id") === id);
    if (index < 0) return null;
    const previousValue = paragraphs[Math.max(0, index - 1)].get("id");
    const previous = typeof previousValue === "string" ? previousValue : null;
    const operation = await this.sign({
      id: crypto.randomUUID(),
      kind: "delete",
      paragraphId: id,
      before: await digest({
        id: paragraphs[index].get("id"),
        type: paragraphs[index].get("type"),
        text: paragraphText(paragraphs[index]),
      }),
      after: await digest(null),
      createdAt: new Date().toISOString(),
    } satisfies EditOperation);
    this.doc.transact(() => {
      this.paragraphStore.delete(index, 1);
      // Notes anchored to the deleted paragraph have nothing left to point at,
      // matching how deleting annotated text inside a paragraph drops its notes.
      removeParagraphAnnotations(this.annotationStore, id);
      this.operationStore.push([operation]);
    }, localOrigin);
    this.undoManager.stopCapturing();
    this.markActivity();
    return previous;
  }

  async changeParagraphType(id: string, type: ScreenplayParagraph["type"]) {
    const paragraph = this.paragraphStore.toArray().find((candidate) => candidate.get("id") === id);
    if (!paragraph || paragraph.get("type") === type) return;
    const operation = await this.sign({
      id: crypto.randomUUID(),
      kind: "type",
      paragraphId: id,
      before: await digest(paragraph.get("type")),
      after: await digest(type),
      createdAt: new Date().toISOString(),
    } satisfies EditOperation);
    this.doc.transact(() => {
      paragraph.set("type", type);
      this.operationStore.push([operation]);
    }, localOrigin);
    this.undoManager.stopCapturing();
    this.markActivity();
  }

  async addAnnotation(annotation: Omit<Annotation, "id" | "createdAt">) {
    // The range is measured against the text on screen, so commit any pending
    // edit first; otherwise that edit would later shift the new note.
    await this.flushPendingEdits();
    const complete: Annotation = {
      ...annotation,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    };
    const signedAnnotation = await this.sign(complete);
    const operation = await this.sign({
      id: crypto.randomUUID(),
      kind: "annotate",
      paragraphId: annotation.paragraphId,
      after: await digest(complete),
      createdAt: complete.createdAt,
    } satisfies EditOperation);
    this.doc.transact(() => {
      this.annotationStore.push([signedAnnotation]);
      this.operationStore.push([operation]);
    }, localOrigin);
    this.markActivity();
  }

  async deleteAnnotation(id: string) {
    const annotations = this.annotationStore.toArray();
    const index = annotations.findIndex((annotation) => annotation.payload.id === id);
    const annotation = annotations[index];
    if (!annotation || !canDeleteAnnotation(annotation, this.identity.id)) return false;

    const operation = await this.sign({
      id: crypto.randomUUID(),
      kind: "resolve",
      paragraphId: annotation.payload.paragraphId,
      before: await digest(annotation.payload),
      after: await digest(null),
      createdAt: new Date().toISOString(),
    } satisfies EditOperation);
    this.doc.transact(() => {
      this.annotationStore.delete(index, 1);
      this.operationStore.push([operation]);
    }, localOrigin);
    this.markActivity();
    return true;
  }

  async checkpoint(message: string) {
    await this.flushPendingEdits();
    return this.commit(message, "manual");
  }

  async saveWorkingCopy(message = "Saved automatically") {
    await this.flushPendingEdits();
    return this.commit(message, "auto");
  }

  async commit(message: string, kind: Checkpoint["kind"] = "manual") {
    if (kind === "manual") this.clearIdleCommitTimer();
    const state = {
      paragraphs: this.snapshot().paragraphs,
      annotations: this.annotationStore.toArray(),
    };
    const stateHash = await digest(state);
    const checkpoints = this.checkpointStore.toArray();
    const currentVersionId = currentVersionIdOf(this.meta);
    const currentVersion = findCheckpoint(checkpoints, currentVersionId);
    if (!shouldCreateVersion(kind, stateHash, currentVersion?.payload.stateHash)) {
      // The script matches the current version, so nothing is left unsaved.
      if (currentVersion && this.hasUnsavedChanges) {
        this.hasUnsavedChanges = false;
        this.emit();
      }
      return currentVersion?.payload.id || null;
    }
    const version = nextVersionLabel(
      currentVersion ? checkpointVersion(currentVersion, checkpoints) : null,
      checkpoints.map((entry) => checkpointVersion(entry, checkpoints)),
    );
    const payload: Checkpoint = {
      id: crypto.randomUUID(),
      parent: currentVersionId,
      version,
      kind,
      message: checkpointMessage(message, kind),
      stateHash,
      operationCount: this.operationStore.length,
      state,
      createdAt: new Date().toISOString(),
    };
    const commit = await this.sign(payload);
    this.doc.transact(() => {
      this.checkpointStore.push([commit]);
      this.meta.set("currentVersionId", payload.id);
    }, localOrigin);
    this.hasUnsavedChanges = false;
    this.emit();
    return payload.id;
  }

  async checkout(commitId: string) {
    const commit = this.checkpointStore.toArray().find((entry) => entry.payload.id === commitId);
    const state = commit?.payload.state;
    if (!commit || !state) return false;
    await this.flushPendingEdits();
    this.clearIdleCommitTimer();
    this.discardPendingEdits();
    this.doc.transact(() => {
      this.paragraphStore.delete(0, this.paragraphStore.length);
      this.paragraphStore.push(state.paragraphs.map(mapParagraph));
      this.annotationStore.delete(0, this.annotationStore.length);
      this.annotationStore.push(state.annotations);
      this.meta.set("currentVersionId", commit.payload.id);
    }, localOrigin);
    this.undoManager.clear();
    this.hasUnsavedChanges = false;
    this.emit();
    return true;
  }

  private discardPendingEdits() {
    for (const timer of this.editTimers.values()) clearTimeout(timer);
    this.editTimers.clear();
    this.pendingEditBefore.clear();
    this.pendingEditAfter.clear();
    this.pendingEditChanges.clear();
  }

  // Versions record paragraphs and annotations only, so title and details
  // edits restart the idle timer without marking the script unsaved.
  private markActivity({ contentChanged = true } = {}) {
    if (contentChanged) this.hasUnsavedChanges = true;
    this.emit();
    this.clearIdleCommitTimer();
    this.idleCommitTimer = setTimeout(() => {
      this.idleCommitTimer = null;
      void this.commit("Saved automatically", "auto");
    }, 10_000);
  }

  private clearIdleCommitTimer() {
    if (!this.idleCommitTimer) return;
    clearTimeout(this.idleCommitTimer);
    this.idleCommitTimer = null;
  }

  async audit() {
    const entries: Signed<unknown>[] = [
      ...this.operationStore.toArray(),
      ...this.annotationStore.toArray(),
      ...this.checkpointStore.toArray(),
    ];
    const results = await Promise.all(entries.map(verify));
    return { valid: results.filter(Boolean).length, total: results.length };
  }

  archive() {
    const snapshot = this.snapshot();
    return {
      schema: "org.subscript.signed-draft/v1",
      exportedAt: new Date().toISOString(),
      owner: this.meta.get("owner"),
      title: snapshot.title,
      logline: snapshot.logline,
      genres: snapshot.genres,
      paragraphs: snapshot.paragraphs,
      annotations: snapshot.annotations,
      operations: snapshot.operations,
      checkpoints: snapshot.checkpoints,
    };
  }

  connect(room: string) {
    this.provider?.destroy();
    const signaling = signalingUrls(this.config.signalingUrl);
    const iceServers = iceServersFor(this.config);
    this.provider = new WebrtcProvider(room, this.doc, {
      signaling,
      peerOpts: { config: { iceServers } },
    });
    this.provider.awareness.setLocalStateField("author", {
      id: this.identity.id,
      name: this.identity.name,
      color: presenceColor(this.identity.id),
    });
    const refresh = () => {
      this.peerCount = Math.max(0, this.provider!.awareness.getStates().size - 1);
      this.emit();
    };
    this.provider.on("status", refresh);
    this.provider.on("peers", refresh);
    this.provider.awareness.on("change", refresh);
    refresh();
  }

  private remotePresences(): CollaboratorPresence[] {
    if (!this.provider) return [];
    return remotePresencesFrom(this.provider.awareness.getStates(), this.doc.clientID);
  }

  setCursor(paragraphId: string, anchor: number, head: number) {
    this.provider?.awareness.setLocalStateField("cursor", { paragraphId, anchor, head });
  }

  clearCursor() {
    this.provider?.awareness.setLocalStateField("cursor", null);
  }

  setPointer(x: number, y: number) {
    this.provider?.awareness.setLocalStateField("pointer", { x, y });
  }

  clearPointer() {
    this.provider?.awareness.setLocalStateField("pointer", null);
  }

  disconnect() {
    this.provider?.destroy();
    this.provider = null;
    this.peerCount = 0;
    this.emit();
  }

  destroy() {
    this.discardPendingEdits();
    this.clearIdleCommitTimer();
    this.provider?.destroy();
    this.persistence.destroy();
    this.doc.destroy();
  }
}
