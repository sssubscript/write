import * as Tooltip from "@radix-ui/react-tooltip";
import { useEffect, useMemo, useState } from "react";
import { AnnotationDialog } from "./components/AnnotationDialog";
import { CheckpointDialog } from "./components/CheckpointDialog";
import { CollaboratorRestoreNotice } from "./components/CollaboratorRestoreNotice";
import { DetailsDialog, useDetailsDraft } from "./components/DetailsDialog";
import { DocumentTitle, Wordmark } from "./components/DocumentTitle";
import { NewScriptDialog } from "./components/NewScriptDialog";
import { ProvenancePanel } from "./components/ProvenancePanel";
import { ScenePanel } from "./components/ScenePanel";
import { ScreenplayPages } from "./components/ScreenplayPages";
import { ShareDialog, useShareDraft } from "./components/ShareDialog";
import { Toolstrip } from "./components/Toolstrip";
import {
  DocumentMenu,
  ImportButton,
  PanelToggleButton,
  PresenceSummary,
  TransferStatus,
  useFdxPicker,
} from "./components/TopbarActions";
import { useAnnotationDraft } from "./hooks/useAnnotationDraft";
import { useCursorPublisher } from "./hooks/useCursorPublisher";
import { useDocumentTransfer } from "./hooks/useDocumentTransfer";
import { useDualDialogueAction } from "./hooks/useDualDialogueAction";
import { useEditorCaret, useFocusRequest } from "./hooks/useEditorCaret";
import { useHistoryCaret } from "./hooks/useHistoryCaret";
import { useHistoryView } from "./hooks/useHistoryView";
import { useKeyboardShortcuts } from "./hooks/useKeyboardShortcuts";
import { compactLayoutQuery, narrowPhoneQuery, useMediaQuery } from "./hooks/useMediaQuery";
import { usePages } from "./hooks/usePages";
import { useDrawerDismiss, usePanelCollapse } from "./hooks/usePanelCollapse";
import { useProjectSession, useSavedScriptTitle } from "./hooks/useProjectSession";
import { useProjectSnapshot } from "./hooks/useProjectSnapshot";
import { useScreenplayEditing } from "./hooks/useScreenplayEditing";
import { useToolShortcuts } from "./hooks/useToolShortcuts";
import { createAnalytics, persistFirstTouch } from "./lib/analytics";
import { focusParagraphEditor } from "./lib/caret";
import { mergeConfig, type WriteConfig } from "./lib/config";
import type { EditorMode } from "./lib/editor_mode";
import { configureStalledOpenRecovery } from "./lib/indexeddb_open";
import type { AnnotationKind } from "./lib/project";

const shellClassName = (scenesCollapsed: boolean, notesCollapsed: boolean, logline: string) =>
  `app-shell subscript-write${scenesCollapsed ? " is-scenes-collapsed" : ""}${notesCollapsed ? " is-notes-collapsed" : ""}${logline ? " has-document-logline" : ""}`;

const toggle = (value: boolean) => !value;

function App({ config: configOverrides }: { config?: Partial<WriteConfig> } = {}) {
  const config = useMemo(() => {
    const merged = mergeConfig(configOverrides);
    // Set during render so it is in place before the identity and draft databases open.
    configureStalledOpenRecovery(merged.cacheFlushUrl);
    return merged;
  }, [configOverrides]);
  const analytics = useMemo(() => createAnalytics(config.analytics), [config.analytics]);
  const [mode, setMode] = useState<EditorMode>("write");
  const [tool, setTool] = useState<AnnotationKind>("comment");
  const [showAnnotations, setShowAnnotations] = useState(true);
  const [singlePageMode, setSinglePageMode] = useState(false);
  const [checkpointOpen, setCheckpointOpen] = useState(false);
  const focusRequest = useFocusRequest();
  const [previewCommitId, setPreviewCommitId] = useState<string | null>(null);
  const [portalRoot, setPortalRoot] = useState<HTMLDivElement | null>(null);
  const [shell, setShell] = useState<HTMLDivElement | null>(null);
  const panels = usePanelCollapse();
  const compactLayout = useMediaQuery(compactLayoutQuery);
  const narrowPhone = useMediaQuery(narrowPhoneQuery);
  useDrawerDismiss(shell, !panels.scenesCollapsed || !panels.notesCollapsed, panels.closeDrawer);

  useEffect(() => {
    persistFirstTouch(window.location.href, document.referrer);
    analytics.recordFirstTouch();
  }, [analytics]);

  const session = useProjectSession(config, analytics, focusRequest, () =>
    setPreviewCommitId(null),
  );
  const { project, identity } = session;
  const snapshot = useProjectSnapshot(project);
  useSavedScriptTitle(session, snapshot);
  const history = useHistoryView(snapshot, project, previewCommitId, setPreviewCommitId);
  const caret = useEditorCaret(snapshot.paragraphs, focusRequest, snapshot.remoteParagraphChanges);
  useCursorPublisher(project);
  useHistoryCaret(project, focusRequest.focusParagraph);
  useKeyboardShortcuts(shell, project, mode, history.isHistoryPreview);
  useToolShortcuts(shell, mode, setTool);
  const dualDialogue = useDualDialogueAction(project, snapshot.paragraphs, caret.activeParagraphId);
  const editing = useScreenplayEditing({
    project,
    mode,
    paragraphs: snapshot.paragraphs,
    pendingCaret: caret.pendingCaret,
    focusParagraph: focusRequest.focusParagraph,
  });
  const annotationDraft = useAnnotationDraft(project, mode, snapshot.paragraphs, tool);
  const transfer = useDocumentTransfer({
    project,
    snapshot,
    projectId: session.projectId,
    identity,
    config,
    analytics,
    openImportedScript: session.openImportedScript,
  });
  const details = useDetailsDraft(snapshot);
  const sharing = useShareDraft(project, session.projectId);
  const fdxPicker = useFdxPicker(transfer.startImport);
  const { pages, pageWrap } = usePages(history.viewedParagraphs, singlePageMode);
  const scenes = useMemo(
    () => history.viewedParagraphs.filter((paragraph) => paragraph.type === "scene-heading"),
    [history.viewedParagraphs],
  );
  const exitPreview = () => setPreviewCommitId(null);

  return (
    <Tooltip.Provider delayDuration={350}>
      <div
        ref={setShell}
        className={shellClassName(panels.scenesCollapsed, panels.notesCollapsed, snapshot.logline)}
      >
        <header className="topbar">
          <Wordmark homepage={config.homepage} />
          <DocumentTitle
            project={project}
            snapshot={snapshot}
            portalRoot={portalRoot}
            onOpenDetails={details.openDetails}
          />
          <div className="topbar-actions">
            <PresenceSummary snapshot={snapshot} />
            <PanelToggleButton
              side="left"
              collapsed={panels.scenesCollapsed}
              onToggle={panels.toggleScenes}
            />
            <PanelToggleButton
              side="right"
              collapsed={panels.notesCollapsed}
              onToggle={panels.toggleNotes}
            />
            <button
              className="quiet-button new-script-button"
              type="button"
              onClick={() => session.setNewScriptOpen(true)}
            >
              New script
            </button>
            <ImportButton onClick={fdxPicker.open} />
            {fdxPicker.input}
            <DocumentMenu
              portalRoot={portalRoot}
              onExportFile={transfer.exportFile}
              onExportArchive={transfer.exportArchive}
              onSaveVersion={() => setCheckpointOpen(true)}
              onImport={compactLayout ? fdxPicker.open : undefined}
              onShare={narrowPhone ? sharing.share : undefined}
            />
            <button className="share-button" type="button" onClick={sharing.share}>
              Share draft
            </button>
            <TransferStatus
              subscriptEnabled={config.subscriptEnabled}
              feedbackStatus={transfer.feedbackStatus}
              feedbackError={transfer.feedbackError}
              importError={transfer.importError}
              onGetFeedback={() => void transfer.getFeedback()}
            />
          </div>
        </header>

        <ScenePanel
          project={project}
          scenes={scenes}
          isHistoryPreview={history.isHistoryPreview}
          tab={session.scenePanelTab}
          onTabChange={session.setScenePanelTab}
          scripts={session.scripts}
          projectId={session.projectId}
          workingVersionLabel={history.workingVersionLabel}
          onPickScene={(sceneId) => {
            panels.closeDrawer();
            // Without scrolling, so the list's smooth scroll to the heading is not cut short.
            if (mode === "write" && !history.isHistoryPreview)
              focusParagraphEditor(sceneId, false, true);
          }}
          onSwitchScript={(projectId) => {
            panels.closeDrawer();
            session.switchScript(projectId, exitPreview);
          }}
          onNewScript={() => session.setNewScriptOpen(true)}
          identity={identity}
          onRenameIdentity={session.onRenameIdentity}
          config={config}
        />

        <main className="editor-stage">
          <Toolstrip
            project={project}
            snapshot={snapshot}
            portalRoot={portalRoot}
            mode={mode}
            setMode={setMode}
            isHistoryPreview={history.isHistoryPreview}
            previewCommit={history.previewCommit}
            onExitPreview={exitPreview}
            singlePageMode={singlePageMode}
            onToggleSinglePage={() => setSinglePageMode(toggle)}
            onInsertElement={(type) => {
              if (history.isHistoryPreview) return;
              const last = snapshot.paragraphs.at(-1);
              if (last) void editing.insertElement(last.id, type);
            }}
            showAnnotations={showAnnotations}
            onToggleAnnotations={() => setShowAnnotations(toggle)}
            dualDialogue={dualDialogue}
            tool={tool}
            setTool={setTool}
          />
          <CollaboratorRestoreNotice
            version={snapshot.collaboratorRestore}
            onDismiss={() => project?.dismissCollaboratorRestore()}
          />
          {session.openError ? (
            <div className="session-error" role="alert">
              <strong>Write couldn't open your draft</strong>
              <p>{session.openError}</p>
            </div>
          ) : null}
          <ScreenplayPages
            pages={pages}
            pageWrap={pageWrap}
            singlePageMode={singlePageMode}
            editing={editing}
            onMouseUp={annotationDraft.selectAcrossElements}
            context={{
              project,
              mode,
              isHistoryPreview: history.isHistoryPreview,
              showAnnotations,
              annotations: history.viewedAnnotations,
              liveParagraphs: snapshot.paragraphs,
              revisionSets: snapshot.revisions,
              presences: snapshot.presences,
              activeParagraphId: caret.activeParagraphId,
              setActiveParagraphId: caret.setActiveParagraphId,
              selectText: annotationDraft.selectText,
            }}
          />
        </main>

        <ProvenancePanel
          project={project}
          snapshot={snapshot}
          annotations={history.viewedAnnotations}
          isHistoryPreview={history.isHistoryPreview}
          identity={identity}
          onSaveVersion={() => setCheckpointOpen(true)}
          history={{
            historyEntries: history.historyEntries,
            previewCommitId,
            workingVersionLabel: history.workingVersionLabel,
            basedOnLabel: history.currentVersion ? history.currentVersionLabel : null,
            onPreview: (commitId) => void history.previewHistoryEntry(commitId),
          }}
        />

        <NewScriptDialog
          open={session.newScriptOpen}
          onOpenChange={session.setNewScriptOpen}
          portalRoot={portalRoot}
          title={session.newScriptTitle}
          onTitleChange={session.setNewScriptTitle}
          onCreate={session.createScript}
        />
        <DetailsDialog project={project} portalRoot={portalRoot} draft={details} />
        <AnnotationDialog draft={annotationDraft} tool={tool} portalRoot={portalRoot} />
        <CheckpointDialog
          open={checkpointOpen}
          onOpenChange={setCheckpointOpen}
          portalRoot={portalRoot}
          project={project}
        />
        <ShareDialog
          open={sharing.shareOpen}
          onOpenChange={sharing.setShareOpen}
          portalRoot={portalRoot}
        />
        <div className="subscript-write-portal-root" ref={setPortalRoot} />
      </div>
    </Tooltip.Provider>
  );
}

export default App;
