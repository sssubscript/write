import { ArrowUturnLeftIcon, ArrowUturnRightIcon } from "@heroicons/react/24/outline";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import * as Tooltip from "@radix-ui/react-tooltip";
import { useRef } from "react";
import { annotationTools } from "../lib/annotation_tools";
import { type EditorMode, editorModes } from "../lib/editor_mode";
import { type ParagraphType, paragraphTypes } from "../lib/fdx";
import {
  type AnnotationKind,
  checkpointVersion,
  type LocalProject,
  type ProjectSnapshot,
} from "../lib/project";

type Checkpoint = ProjectSnapshot["checkpoints"][number];

function ModeSwitch({ mode, setMode }: { mode: EditorMode; setMode: (mode: EditorMode) => void }) {
  return (
    <div className="mode-switch" role="tablist" aria-label="Mode">
      {(Object.keys(editorModes) as EditorMode[]).map((item) => (
        <button
          type="button"
          className={mode === item ? "is-active" : ""}
          key={item}
          role="tab"
          aria-selected={mode === item}
          onClick={() => setMode(item)}
        >
          {editorModes[item].label}
        </button>
      ))}
    </div>
  );
}

function UndoRedoButtons({
  project,
  snapshot,
  isHistoryPreview,
}: {
  project: LocalProject | null;
  snapshot: Pick<ProjectSnapshot, "canUndo" | "canRedo">;
  isHistoryPreview: boolean;
}) {
  return (
    <>
      <button
        type="button"
        className="history-action"
        disabled={!snapshot.canUndo || isHistoryPreview}
        onClick={() => project?.undo()}
        title="Undo (Ctrl+Z)"
      >
        <ArrowUturnLeftIcon aria-hidden="true" /> Undo
      </button>
      <button
        type="button"
        className="history-action"
        disabled={!snapshot.canRedo || isHistoryPreview}
        onClick={() => project?.redo()}
        title="Redo (Ctrl+Shift+Z)"
      >
        <ArrowUturnRightIcon aria-hidden="true" /> Redo
      </button>
    </>
  );
}

function HistoryPreviewBar({
  project,
  previewCommit,
  checkpoints,
  onExitPreview,
}: {
  project: LocalProject | null;
  previewCommit: Checkpoint;
  checkpoints: Checkpoint[];
  onExitPreview: () => void;
}) {
  return (
    <div className="history-preview-bar">
      <span>Viewing {checkpointVersion(previewCommit, checkpoints)}</span>
      <button type="button" onClick={onExitPreview}>
        Return to current version
      </button>
      <button
        type="button"
        className="is-active edit-from-here"
        onClick={() => void project?.checkout(previewCommit.payload.id).then(() => onExitPreview())}
      >
        Edit from here
      </button>
    </div>
  );
}

/** What the dual-dialogue button does for the speech holding the caret; null when it can't. */
export type DualDialogueAction = { dual: boolean; toggle: () => void } | null;

function DualDialogueButton({
  action,
  isHistoryPreview,
}: {
  action: DualDialogueAction;
  isHistoryPreview: boolean;
}) {
  return (
    <button
      type="button"
      className={action?.dual ? "is-active" : ""}
      aria-pressed={action?.dual ?? false}
      disabled={!action || isHistoryPreview}
      title="Put this speech beside the one before it, or back below it"
      // Keep the caret in the script, so the button knows which speech it is in.
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => action?.toggle()}
    >
      Dual dialogue
    </button>
  );
}

function WriteTools({
  portalRoot,
  onInsertElement,
  isHistoryPreview,
  showAnnotations,
  onToggleAnnotations,
  dualDialogue,
}: {
  portalRoot: HTMLElement | null;
  onInsertElement: (type: ParagraphType) => void;
  isHistoryPreview: boolean;
  showAnnotations: boolean;
  onToggleAnnotations: () => void;
  dualDialogue: DualDialogueAction;
}) {
  // Radix returns focus to the trigger when the menu closes; after choosing an element the
  // new paragraph has to keep focus so typing goes into it.
  const insertedElement = useRef(false);
  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild disabled={isHistoryPreview}>
          <button type="button" className="insert-element-button">
            <span className="insert-plus">＋</span> Element
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal container={portalRoot}>
          <DropdownMenu.Content
            className="menu element-menu"
            align="start"
            onCloseAutoFocus={(event) => {
              if (insertedElement.current) event.preventDefault();
              insertedElement.current = false;
            }}
          >
            {paragraphTypes.map((item) => (
              <DropdownMenu.Item
                className="menu-item element-menu-item"
                key={item.value}
                onSelect={() => {
                  insertedElement.current = true;
                  onInsertElement(item.value);
                }}
              >
                <span>{item.label}</span>
              </DropdownMenu.Item>
            ))}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <DualDialogueButton action={dualDialogue} isHistoryPreview={isHistoryPreview} />
      <button
        type="button"
        className={showAnnotations ? "is-active" : ""}
        aria-pressed={showAnnotations}
        onClick={onToggleAnnotations}
      >
        {showAnnotations ? "Hide notes" : "Show notes"}
      </button>
    </>
  );
}

function AnnotateTools({
  portalRoot,
  tool,
  setTool,
}: {
  portalRoot: HTMLElement | null;
  tool: AnnotationKind;
  setTool: (tool: AnnotationKind) => void;
}) {
  return annotationTools.map((item) => (
    <Tooltip.Root key={item.kind}>
      <Tooltip.Trigger asChild>
        <button
          type="button"
          className={tool === item.kind ? "is-active" : ""}
          onClick={() => setTool(item.kind)}
          aria-pressed={tool === item.kind}
        >
          <span className={`tool-icon tool-${item.kind}`} />
          {item.label}
        </button>
      </Tooltip.Trigger>
      <Tooltip.Portal container={portalRoot}>
        <Tooltip.Content className="tooltip" sideOffset={8}>
          Select text to {item.label.toLowerCase()} · {item.key}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  ));
}

export function Toolstrip(props: {
  project: LocalProject | null;
  snapshot: ProjectSnapshot;
  portalRoot: HTMLElement | null;
  mode: EditorMode;
  setMode: (mode: EditorMode) => void;
  isHistoryPreview: boolean;
  previewCommit: Checkpoint | null;
  onExitPreview: () => void;
  singlePageMode: boolean;
  onToggleSinglePage: () => void;
  onInsertElement: (type: ParagraphType) => void;
  showAnnotations: boolean;
  onToggleAnnotations: () => void;
  dualDialogue: DualDialogueAction;
  tool: AnnotationKind;
  setTool: (tool: AnnotationKind) => void;
}) {
  const { mode, portalRoot } = props;
  return (
    <div className="toolstrip" aria-label={editorModes[mode].toolbarLabel}>
      <ModeSwitch mode={mode} setMode={props.setMode} />
      <span className="tool-divider" />
      <UndoRedoButtons
        project={props.project}
        snapshot={props.snapshot}
        isHistoryPreview={props.isHistoryPreview}
      />
      {props.previewCommit && (
        <HistoryPreviewBar
          project={props.project}
          previewCommit={props.previewCommit}
          checkpoints={props.snapshot.checkpoints}
          onExitPreview={props.onExitPreview}
        />
      )}
      <button type="button" aria-pressed={props.singlePageMode} onClick={props.onToggleSinglePage}>
        {props.singlePageMode ? "Paged view" : "Single page"}
      </button>
      {mode === "write" && (
        <WriteTools
          portalRoot={portalRoot}
          onInsertElement={props.onInsertElement}
          isHistoryPreview={props.isHistoryPreview}
          showAnnotations={props.showAnnotations}
          onToggleAnnotations={props.onToggleAnnotations}
          dualDialogue={props.dualDialogue}
        />
      )}
      {mode === "annotate" && (
        <AnnotateTools portalRoot={portalRoot} tool={props.tool} setTool={props.setTool} />
      )}
    </div>
  );
}
