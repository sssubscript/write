import * as Y from "yjs";
import { removeAnnotationCopies, uniqueAnnotations } from "./annotation_duplicates";
import type { WriteConfig } from "./config";
import type { ScreenplayParagraph } from "./fdx";
import { blankParagraph } from "./fdx";
import type { DeviceIdentity, Signed } from "./identity";
import { digest, sign as signPayload } from "./identity";
import { prepareDatabase, ResilientIndexeddbPersistence } from "./persistence";
import { AnnotationRepair } from "./project_annotation_repair";
import {
  annotationsAfterEdit,
  canDeleteAnnotation,
  removeParagraphAnnotations,
  replaceParagraphAnnotations,
} from "./project_annotations";
import { auditSignatures } from "./project_audit";
import { ProjectCollaboration } from "./project_collaboration";
import {
  mapParagraph,
  migrateAllParagraphTextToYText,
  paragraphText,
  parseStoredGenres,
  readParagraph,
  reorderSceneParagraphs,
  updateParagraphText,
} from "./project_document";
import { HistoryCarets, type HistoryCaretTracking } from "./project_history_caret";
import { openSerially } from "./project_opening";
import { paragraphDeletion } from "./project_paragraph_deletion";
import { moveSceneInStore, removeDuplicateParagraphs } from "./project_paragraph_moves";
import {
  insertParagraphAt,
  insertParagraphsAt,
  orderedParagraphs,
  removeParagraph,
  repairParagraphOrder,
  setParagraphType,
  withOrderKeys,
} from "./project_paragraph_order";
import { PendingEdits } from "./project_pending_edits";
import { collaboratorRestoredVersion } from "./project_remote_restore";
import type {
  Annotation,
  AnnotationEntry,
  Checkpoint,
  EditOperation,
  ProjectSnapshot,
  TextDelta,
} from "./project_types";
import { UndoSteps } from "./project_undo_steps";
import {
  findRestorableVersion,
  planVersion,
  recordVersion,
  restoreVersion,
  type VersionStores,
} from "./project_version_commits";
import { currentVersionIdOf } from "./project_versions";

export { anchoredAnnotation, canDeleteAnnotation } from "./project_annotations";
export {
  parseStoredGenres,
  reorderSceneParagraphs,
  updateYText,
} from "./project_document";
export type {
  Annotation,
  AnnotationEntry,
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
const repairOrigin = Symbol("duplicate-paragraph-repair");
const migrationOrigin = Symbol("paragraph-migration");
// How close together local changes must be to undo as one step.
const UNDO_CAPTURE_TIMEOUT = 500;

/** Optional settings for `LocalProject.open`. */
export interface OpenOptions {
  projectId?: string;
  initialTitle?: string;
  /** Paragraphs an empty project starts with, recorded as an import. */
  initialParagraphs?: ScreenplayParagraph[];
  /**
   * Whether an empty project gets a document of its own (default true). A script joining a share
   * room starts empty and takes the room's document, instead of a blank document of its own that
   * would merge into the shared one.
   */
  seedEmpty?: boolean;
}

export class LocalProject {
  readonly doc = new Y.Doc();
  readonly persistence: ResilientIndexeddbPersistence;
  private readonly meta = this.doc.getMap<string>("meta");
  private readonly paragraphStore = this.doc.getArray<Y.Map<unknown>>("paragraphs");
  private readonly annotationStore = this.doc.getArray<AnnotationEntry>("annotations");
  private readonly operationStore = this.doc.getArray<Signed<EditOperation>>("operations");
  private readonly checkpointStore = this.doc.getArray<Signed<Checkpoint>>("checkpoints");
  private readonly versionStores: VersionStores = {
    meta: this.meta,
    paragraphStore: this.paragraphStore,
    annotationStore: this.annotationStore,
    checkpointStore: this.checkpointStore,
  };
  private readonly undoManager = new Y.UndoManager([this.paragraphStore, this.annotationStore], {
    trackedOrigins: new Set([localOrigin]),
    captureTimeout: UNDO_CAPTURE_TIMEOUT,
  });
  private readonly undoSteps = new UndoSteps(this.undoManager, UNDO_CAPTURE_TIMEOUT);
  private readonly historyCarets = new HistoryCarets(this.undoManager, (paragraphId) => {
    const paragraph = this.paragraphById(paragraphId);
    return paragraph ? paragraphText(paragraph).length : null;
  });
  private listeners = new Set<() => void>();
  private readonly collaboration: ProjectCollaboration;
  private readonly annotationRepair: AnnotationRepair;
  private snapshotCache: ProjectSnapshot | null = null;
  private pendingEdits = new PendingEdits();
  private committingEdits = new Map<string, Promise<void>>();
  private signingOperations = new Set<Promise<void>>();
  private idleCommitTimer: ReturnType<typeof setTimeout> | null = null;
  private hasUnsavedChanges = false;
  // The version a collaborator last checked out, until this writer dismisses the notice.
  private collaboratorRestore: string | null = null;
  // How many transactions from collaborators have changed the paragraphs.
  private remoteParagraphChanges = 0;

  // A rename still being saved; signing waits for it so nothing is signed with the old name.
  private identityUpdate: Promise<void> = Promise.resolve();

  private sign = async <T>(payload: T) => {
    await this.identityUpdate;
    return signPayload(this.identity, payload, this.config);
  };

  /**
   * Adds the operation to the log once it is signed. Signing can wait on a token refresh, so
   * edits that move the caret apply to the document first and are logged here afterwards.
   */
  private logWhenSigned(operation: Promise<EditOperation | EditOperation[]>) {
    const documentId = this.meta.get("documentId");
    const signing = operation
      .then((operations) => Promise.all([operations].flat().map(this.sign)))
      .then((signed) => {
        if (this.meta.get("documentId") !== documentId) return;
        this.doc.transact(() => this.operationStore.push(signed), localOrigin);
      })
      .finally(() => this.signingOperations.delete(signing));
    // flushPendingEdits reports a failed signature; this only keeps it from going unhandled.
    signing.catch(() => undefined);
    this.signingOperations.add(signing);
  }

  private constructor(
    private identity: DeviceIdentity,
    projectId: string,
    private readonly config: WriteConfig,
  ) {
    this.collaboration = new ProjectCollaboration(
      this.doc,
      config,
      () => this.identity,
      () => this.emit(),
    );
    this.persistence = new ResilientIndexeddbPersistence(`subscript-editor-${projectId}`, this.doc);
    this.doc.on("afterTransaction", this.countRemoteParagraphChange);
    this.doc.on("update", this.emit);
    this.paragraphStore.observe(this.repairRemoteDuplicates);
    this.meta.observe(this.noticeCollaboratorRestore);
    this.annotationRepair = new AnnotationRepair(
      this.doc,
      this.annotationStore,
      (paragraphId) => {
        const paragraph = this.paragraphById(paragraphId);
        return paragraph ? paragraphText(paragraph) : undefined;
      },
      this.sign,
      () => this.identity.id,
    );
    this.undoManager.on("stack-item-added", this.emit);
    this.undoManager.on("stack-item-popped", this.emit);
    this.undoManager.on("stack-cleared", this.emit);
  }

  static async open(
    identity: DeviceIdentity,
    config: WriteConfig,
    {
      projectId = "local-draft",
      initialTitle = "Untitled screenplay",
      initialParagraphs,
      seedEmpty = true,
    }: OpenOptions = {},
  ) {
    return openSerially(projectId, async () => {
      await prepareDatabase(`subscript-editor-${projectId}`);
      const project = new LocalProject(identity, projectId, config);
      await project.persistence.whenSynced;
      project.migrateParagraphText();
      project.migrateParagraphOrder();
      await project.annotationRepair.run();
      if (seedEmpty) await project.seedIfEmpty(initialTitle, initialParagraphs);
      return project;
    });
  }

  /** Starts a new script in a project that has none, from `paragraphs` when there are any. */
  private async seedIfEmpty(title: string, paragraphs: ScreenplayParagraph[] | undefined) {
    if (this.paragraphStore.length > 0) return;
    if (paragraphs?.length) await this.replaceDocument(title, paragraphs);
    else this.createDocument(title);
  }

  // Two peers moving the same scene concurrently each re-insert a copy of it; keep one copy.
  private repairRemoteDuplicates = (_event: unknown, transaction: Y.Transaction) => {
    if (transaction.local) return;
    this.doc.transact(() => removeDuplicateParagraphs(this.paragraphStore), repairOrigin);
  };

  private countRemoteParagraphChange = (transaction: Y.Transaction) => {
    if (!transaction.local && transaction.changedParentTypes.has(this.paragraphStore))
      this.remoteParagraphChanges++;
  };

  // A collaborator's checkout replaced the script, so this writer's undo history no longer applies.
  private noticeCollaboratorRestore = (event: Y.YMapEvent<string>, transaction: Y.Transaction) => {
    const version = collaboratorRestoredVersion(event, transaction, this.versionStores);
    if (!version) return;
    this.collaboratorRestore = version;
    this.undoManager.clear();
    this.emit();
  };

  dismissCollaboratorRestore() {
    this.collaboratorRestore = null;
    this.emit();
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private migrateParagraphText() {
    this.doc.transact(() => migrateAllParagraphTextToYText(this.paragraphStore), localOrigin);
  }

  // Documents written before paragraphs had order keys or scenes read in array order or by
  // whole-document keys; give every paragraph a scene and key where it reads. Not an undoable edit, so it uses its own origin.
  private migrateParagraphOrder() {
    this.doc.transact(() => repairParagraphOrder(this.paragraphStore), migrationOrigin);
  }

  private paragraphById(id: string) {
    return this.paragraphStore.toArray().find((candidate) => candidate.get("id") === id);
  }

  /** The paragraph maps in reading order. */
  private orderedParagraphs() {
    return orderedParagraphs(this.paragraphStore);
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
        paragraphs: this.orderedParagraphs().map(readParagraph),
        annotations: uniqueAnnotations(this.annotationStore.toArray()),
        operations: this.operationStore.toArray(),
        checkpoints: this.checkpointStore.toArray(),
        currentVersionId: currentVersionIdOf(this.meta),
        hasUnsavedChanges: this.hasUnsavedChanges || this.checkpointStore.length === 0,
        peers: this.collaboration.peers,
        connected: this.collaboration.connected,
        relay: this.collaboration.relay,
        presences: this.collaboration.presences(),
        canUndo: this.undoManager.undoStack.length > 0,
        canRedo: this.undoManager.redoStack.length > 0,
        collaboratorRestore: this.collaboratorRestore,
        remoteParagraphChanges: this.remoteParagraphChanges,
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
      this.paragraphStore.push(withOrderKeys(paragraphs));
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
      this.paragraphStore.push(withOrderKeys(paragraphs));
    }, localOrigin);
    this.undoManager.clear();
    void this.signCreatedDocument(documentId, paragraphs);
    this.markActivity();
    return paragraph.id;
  }

  /** Saves the trimmed title, or the default for a blank one, and returns what was saved. */
  updateTitle(title: string) {
    const saved = title.trim() || "Untitled screenplay";
    this.doc.transact(() => {
      this.meta.set("title", saved);
    }, localOrigin);
    this.markActivity({ contentChanged: false });
    return saved;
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
    const paragraph = this.paragraphById(id);
    if (!paragraph || paragraphText(paragraph) === text) return;
    this.pendingEdits.noteBefore(id, paragraphText(paragraph));
    let change: TextDelta | null = null;
    this.doc.transact(() => {
      change = updateParagraphText(paragraph, text);
    }, localOrigin);
    if (!change) return;
    this.pendingEdits.record(id, text, change, () => void this.commitParagraph(id));
    this.markActivity();
  }

  /**
   * Lets undo and redo put the editor's caret back where the change happened: `current` reads
   * the caret before each change, and `restore` moves it after an undo or redo.
   */
  trackHistoryCaret(tracking: HistoryCaretTracking | null) {
    this.historyCarets.track(tracking);
  }

  /**
   * Runs `edit`, such as a paste of several elements, as one undo step: one undo removes every
   * change it made and one redo restores them, rather than one step per paragraph it adds.
   */
  asOneUndoStep<T>(edit: () => Promise<T>) {
    return this.undoSteps.group(edit);
  }

  /**
   * Applies every document change `edit` makes as one update, so collaborators receive them
   * together, such as all the elements of a paste, rather than one at a time. Only changes made
   * before `edit` returns are included; signing they start can be awaited afterwards.
   */
  asOneUpdate<T>(edit: () => T): T {
    let result: T | undefined;
    this.doc.transact(() => {
      result = edit();
    }, localOrigin);
    return result as T;
  }

  undo() {
    return this.stepHistory(this.undoManager.undoStack, () => this.undoManager.undo());
  }

  redo() {
    return this.stepHistory(this.undoManager.redoStack, () => this.undoManager.redo());
  }

  private stepHistory(stack: unknown[], run: () => Y.UndoManager["undoStack"][number] | null) {
    if (!stack.length) return false;
    this.discardPendingEdits();
    this.historyCarets.step(run);
    this.markActivity();
    return true;
  }

  async flushPendingEdits() {
    while (
      this.pendingEdits.scheduledIds().length ||
      this.committingEdits.size ||
      this.signingOperations.size
    ) {
      const pending = this.pendingEdits.scheduledIds().map((id) => this.commitParagraph(id));
      await Promise.all([
        ...pending,
        ...this.committingEdits.values(),
        ...this.signingOperations.values(),
      ]);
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
    const paragraph = this.paragraphById(id);
    const edit = this.pendingEdits.take(id);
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
    const paragraphAnnotations = uniqueAnnotations(this.annotationStore.toArray()).filter(
      (annotation) => annotation.payload.paragraphId === id,
    );
    const resignedAnnotations = await annotationsAfterEdit(
      paragraphAnnotations,
      edit,
      this.sign,
      this.identity.id,
    );
    this.doc.transact(() => this.operationStore.push([operation]), localOrigin);
    if (!resignedAnnotations) return;
    this.doc.transact(
      () =>
        replaceParagraphAnnotations(
          this.annotationStore,
          paragraphAnnotations,
          resignedAnnotations,
        ),
      localOrigin,
    );
    this.undoSteps.end();
    this.markActivity();
  }

  async insertParagraph(afterId: string, type: ScreenplayParagraph["type"]) {
    const paragraphs = this.orderedParagraphs();
    const afterIndex = paragraphs.findIndex((paragraph) => paragraph.get("id") === afterId);
    return this.insertEmptyParagraph(
      afterIndex < 0 ? paragraphs.length : afterIndex + 1,
      type,
      (paragraph) => ({ afterId, paragraph }),
    );
  }

  /**
   * Inserts `paragraphs` in order directly after `afterId` (at the end if it is missing) as one
   * document change, so the editor renders and paginates once however many there are. Each is
   * logged as a signed insert of its text. Returns the new paragraphs' ids.
   */
  insertParagraphs(afterId: string, paragraphs: Omit<ScreenplayParagraph, "id">[]) {
    const inserted = paragraphs.map((paragraph) => ({ id: crypto.randomUUID(), ...paragraph }));
    if (!inserted.length) return [];
    const ordered = this.orderedParagraphs();
    const afterIndex = ordered.findIndex((paragraph) => paragraph.get("id") === afterId);
    const createdAt = new Date().toISOString();
    this.logWhenSigned(
      Promise.all(
        inserted.map(async (paragraph, index) => ({
          id: crypto.randomUUID(),
          kind: "insert" as const,
          paragraphId: paragraph.id,
          after: await digest({ afterId: inserted[index - 1]?.id ?? afterId, paragraph }),
          createdAt,
        })),
      ),
    );
    this.doc.transact(() => {
      insertParagraphsAt(
        this.paragraphStore,
        afterIndex < 0 ? ordered.length : afterIndex + 1,
        inserted.map(mapParagraph),
      );
    }, localOrigin);
    this.undoSteps.end();
    this.markActivity();
    return inserted.map((paragraph) => paragraph.id);
  }

  /** Inserts an empty paragraph directly before `beforeId`, or at the end if it is missing. */
  async insertParagraphBefore(beforeId: string, type: ScreenplayParagraph["type"]) {
    const paragraphs = this.orderedParagraphs();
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
    const createdAt = new Date().toISOString();
    this.logWhenSigned(
      digest(placement(paragraph)).then(
        (after): EditOperation => ({
          id: crypto.randomUUID(),
          kind: "insert",
          paragraphId: paragraph.id,
          after,
          createdAt,
        }),
      ),
    );
    this.doc.transact(() => {
      insertParagraphAt(this.paragraphStore, index, mapParagraph(paragraph));
    }, localOrigin);
    this.undoSteps.end();
    this.markActivity();
    return paragraph.id;
  }

  async moveScene(sceneId: string, beforeSceneId: string | null) {
    const current = this.orderedParagraphs().map((paragraph) => ({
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
      if (moveSceneInStore(this.paragraphStore, sceneId, beforeSceneId))
        this.operationStore.push([operation]);
    }, localOrigin);
    this.undoSteps.end();
    this.markActivity();
    return true;
  }

  async deleteParagraph(id: string) {
    if (this.paragraphStore.length <= 1) return null;
    const deletion = paragraphDeletion(this.orderedParagraphs(), id);
    if (!deletion) return null;
    const { target, previous, deleted } = deletion;
    const createdAt = new Date().toISOString();
    this.logWhenSigned(
      Promise.all([digest(deleted), digest(null)]).then(
        ([before, after]): EditOperation => ({
          id: crypto.randomUUID(),
          kind: "delete",
          paragraphId: id,
          before,
          after,
          createdAt,
        }),
      ),
    );
    this.doc.transact(() => {
      removeParagraph(this.paragraphStore, target);
      // Notes anchored to the deleted paragraph have nothing left to point at,
      // matching how deleting annotated text inside a paragraph drops its notes.
      removeParagraphAnnotations(this.annotationStore, id);
    }, localOrigin);
    this.undoSteps.end();
    this.markActivity();
    return previous;
  }

  async changeParagraphType(id: string, type: ScreenplayParagraph["type"]) {
    const paragraph = this.paragraphById(id);
    if (!paragraph || paragraph.get("type") === type) return;
    const createdAt = new Date().toISOString();
    this.logWhenSigned(
      Promise.all([digest(paragraph.get("type")), digest(type)]).then(
        ([before, after]): EditOperation => ({
          id: crypto.randomUUID(),
          kind: "type",
          paragraphId: id,
          before,
          after,
          createdAt,
        }),
      ),
    );
    this.doc.transact(() => {
      setParagraphType(this.paragraphStore, paragraph, type);
    }, localOrigin);
    this.undoSteps.end();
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
    const annotation = uniqueAnnotations(this.annotationStore.toArray()).find(
      (candidate) => candidate.payload.id === id,
    );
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
      // Every copy, in case concurrent edits left more than one (#294).
      removeAnnotationCopies(this.annotationStore, id);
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
    const plan = await planVersion(this.versionStores, {
      kind,
      message,
      operationCount: this.operationStore.length,
      state: {
        paragraphs: this.snapshot().paragraphs,
        annotations: this.snapshot().annotations,
      },
    });
    return plan.payload ? this.saveVersion(plan.payload) : this.keepCurrentVersion(plan.current);
  }

  private async saveVersion(payload: Checkpoint) {
    const version = await this.sign(payload);
    this.doc.transact(() => recordVersion(this.versionStores, version), localOrigin);
    this.markSaved();
    return payload.id;
  }

  /** The script matches the current version, so nothing is left unsaved. */
  private keepCurrentVersion(current: Signed<Checkpoint> | undefined) {
    if (current && this.hasUnsavedChanges) this.markSaved();
    return current?.payload.id || null;
  }

  async checkout(commitId: string) {
    const version = findRestorableVersion(this.versionStores, commitId);
    if (!version) return false;
    await this.flushPendingEdits();
    this.clearIdleCommitTimer();
    this.discardPendingEdits();
    this.doc.transact(() => restoreVersion(this.versionStores, version), localOrigin);
    this.undoManager.clear();
    this.collaboratorRestore = null;
    this.markSaved();
    return true;
  }

  private markSaved() {
    this.hasUnsavedChanges = false;
    this.emit();
  }

  private discardPendingEdits() {
    this.pendingEdits.clear();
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

  audit() {
    return auditSignatures(
      {
        operations: this.operationStore.toArray(),
        annotations: this.annotationStore.toArray(),
        checkpoints: this.checkpointStore.toArray(),
      },
      this.config,
    );
  }

  /** Builds the signed archive, first signing any pending edits so it matches the text on screen. */
  async archive() {
    await this.flushPendingEdits();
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

  /** Joins the collaboration room for an invite secret; see `ProjectCollaboration.connect`. */
  connect(secret: string) {
    return this.collaboration.connect(secret);
  }

  /** The invite secret of the room this project joined, or null while it stays local. */
  get room() {
    return this.collaboration.room;
  }

  /** Adopts a renamed device identity, or a late account identity, for collaborators' presence and newly signed edits. */
  setIdentity(identity: DeviceIdentity) {
    this.identity = identity;
    this.collaboration.publishAuthor();
  }

  /** Adopts a rename that is still being saved; anything signed meanwhile waits for it. */
  adoptIdentity(pending: Promise<DeviceIdentity>) {
    this.identityUpdate = pending.then(
      (identity) => this.setIdentity(identity),
      () => undefined,
    );
  }

  setCursor(paragraphId: string, anchor: number, head: number) {
    this.collaboration.setCursor(paragraphId, anchor, head);
  }

  clearCursor() {
    this.collaboration.clearCursor();
  }

  setPointer(x: number, y: number) {
    this.collaboration.setPointer(x, y);
  }

  clearPointer() {
    this.collaboration.clearPointer();
  }

  disconnect() {
    this.collaboration.disconnect();
  }

  destroy() {
    this.discardPendingEdits();
    this.clearIdleCommitTimer();
    this.collaboration.destroy();
    this.persistence.destroy();
    this.doc.destroy();
  }
}
