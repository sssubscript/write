import { type RefObject, useEffect, useRef, useState } from "react";
import { extendAnnotationSelection } from "../lib/annotation_keyboard";
import { type EditorMode, editorModes } from "../lib/editor_mode";
import type { ScreenplayParagraph } from "../lib/fdx";
import { dialogueContinuations } from "../lib/pagination";
import type { LocalProject } from "../lib/project";
import { ParagraphView, type ParagraphViewContext } from "./ParagraphView";
import { RemotePointers } from "./RemotePresence";

// React's onBeforeInput is a keypress-based polyfill without `inputType` or target ranges, and
// misses deletions, so native edits are guarded with a DOM listener.
function useNativeEditGuard(
  host: RefObject<HTMLDivElement | null>,
  guard: (event: InputEvent) => void,
) {
  const latestGuard = useRef(guard);
  latestGuard.current = guard;
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const listener = (event: InputEvent) => latestGuard.current(event);
    element.addEventListener("beforeinput", listener);
    return () => element.removeEventListener("beforeinput", listener);
  }, [host]);
}

const clampUnit = (value: number) => Math.max(0, Math.min(1, value));

/** Shares this writer's pointer with collaborators at most once per animation frame. */
function usePointerPublisher(project: LocalProject | null) {
  const pointerFrame = useRef<number | null>(null);
  return (event: React.PointerEvent<HTMLElement>) => {
    if (!project || event.pointerType === "touch" || pointerFrame.current !== null) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = clampUnit((event.clientX - bounds.left) / bounds.width);
    const y = clampUnit((event.clientY - bounds.top) / bounds.height);
    pointerFrame.current = requestAnimationFrame(() => {
      project.setPointer(x, y);
      pointerFrame.current = null;
    });
  };
}

const paragraphAtPointer = (event: React.MouseEvent<HTMLElement>) =>
  [...event.currentTarget.querySelectorAll<HTMLElement>(".paragraph")].find((element) => {
    const bounds = element.getBoundingClientRect();
    return event.clientY >= bounds.top && event.clientY <= bounds.bottom;
  });

const pageClassName = (mode: EditorMode, isHistoryPreview: boolean) =>
  `screenplay-page${mode === "annotate" ? " screenplay-page--annotate" : ""}${isHistoryPreview ? " screenplay-page--history-preview" : ""}`;

type EditingHandlers = {
  handleScreenplayKey: (event: React.KeyboardEvent<HTMLDivElement>) => void;
  handleScreenplayInput: (event: React.FormEvent<HTMLDivElement>) => void;
  guardNativeEdit: (event: InputEvent) => void;
  copyFormattedSelection: (event: React.ClipboardEvent<HTMLDivElement>) => void;
  pastePlainOrScreenplayText: (event: React.ClipboardEvent<HTMLDivElement>) => void;
  cutFormattedSelection: (event: React.ClipboardEvent<HTMLDivElement>) => void;
  insertElement: (afterId: string, type: "action") => Promise<void>;
};

export function ScreenplayPages({
  pages,
  pageWrap,
  singlePageMode,
  context,
  editing,
  onMouseUp,
}: {
  pages: ScreenplayParagraph[][];
  pageWrap: RefObject<HTMLDivElement | null>;
  singlePageMode: boolean;
  context: Omit<ParagraphViewContext, "hoveredParagraphId">;
  editing: EditingHandlers;
  onMouseUp: () => void;
}) {
  const [hoveredParagraphId, setHoveredParagraphId] = useState<string | null>(null);
  const publishPointer = usePointerPublisher(context.project);
  useNativeEditGuard(pageWrap, editing.guardNativeEdit);
  const { mode, isHistoryPreview, project } = context;
  const editable = mode === "write" && !isHistoryPreview;
  const annotating = mode === "annotate" && !isHistoryPreview;
  const lastParagraph = context.liveParagraphs.at(-1);
  const showsAddElementButton = editable && lastParagraph !== undefined;
  const paragraphContext = { ...context, hoveredParagraphId };
  const continuations = singlePageMode ? [] : dialogueContinuations(pages);

  const updateHoveredParagraph = (event: React.MouseEvent<HTMLElement>) => {
    const nextParagraphId = paragraphAtPointer(event)?.dataset.paragraphId || null;
    setHoveredParagraphId((current) => (current === nextParagraphId ? current : nextParagraphId));
  };

  return (
    // One editing host spans every page, so the caret and selections move across page breaks.
    <div
      className={`page-wrap screenplay-editable${singlePageMode ? " page-wrap--single" : ""}`}
      ref={pageWrap}
      contentEditable={editable}
      suppressContentEditableWarning
      // Focusable in Annotate mode so Shift+Arrow can select the read-only text for a note.
      tabIndex={annotating ? 0 : undefined}
      onKeyDown={(event) => {
        if (annotating) extendAnnotationSelection(event);
        else editing.handleScreenplayKey(event);
      }}
      onInput={editing.handleScreenplayInput}
      onCopy={editing.copyFormattedSelection}
      onPaste={editing.pastePlainOrScreenplayText}
      onCut={editing.cutFormattedSelection}
    >
      {pages.map((page, pageIndex) => {
        const isFirstPage = pageIndex === 0;
        const isLastPage = pageIndex === pages.length - 1;
        const continuation = continuations[pageIndex];
        return (
          <section
            className={pageClassName(mode, isHistoryPreview)}
            aria-label={`Editable screenplay page ${pageIndex + 1}`}
            data-page-number={pageIndex + 1}
            key={`page-${page.map((paragraph) => paragraph.id).join("-")}`}
            onPointerMove={isFirstPage ? publishPointer : undefined}
            onPointerLeave={isFirstPage ? () => project?.clearPointer() : undefined}
            onMouseMove={editable ? updateHoveredParagraph : undefined}
            onMouseLeave={() => setHoveredParagraphId(null)}
            onMouseUp={onMouseUp}
          >
            <span className="page-chrome" contentEditable={false}>
              <RemotePointers presences={context.presences} />
              <span className="page-number">{pageIndex + 1}.</span>
            </span>
            {continuation?.continuedCharacter && (
              <p className="dialogue-continued" contentEditable={false}>
                {continuation.continuedCharacter}
              </p>
            )}
            <div className="screenplay-page-text">
              {page.map((paragraph) => (
                <ParagraphView
                  key={paragraph.id}
                  paragraph={paragraph}
                  context={paragraphContext}
                />
              ))}
            </div>
            {continuation?.more && (
              <p className="dialogue-more" contentEditable={false}>
                (MORE)
              </p>
            )}
            {isLastPage && showsAddElementButton && (
              <button
                className="page-add-element"
                contentEditable={false}
                type="button"
                onClick={() => void editing.insertElement(lastParagraph.id, "action")}
              >
                <span>＋</span> Add screenplay element
              </button>
            )}
            {isLastPage && (
              <p className="writing-hint" contentEditable={false}>
                {editorModes[mode].description}
              </p>
            )}
          </section>
        );
      })}
    </div>
  );
}
