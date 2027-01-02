import { type RefObject, useEffect, useRef, useState } from "react";
import { extendAnnotationSelection } from "../lib/annotation_keyboard";
import { dualDialogueLayout } from "../lib/dual_dialogue";
import { type EditorMode, editorModes } from "../lib/editor_mode";
import type { ScreenplayParagraph } from "../lib/fdx";
import { dialogueContinuations, pageNumbers } from "../lib/pagination";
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

/**
 * Shares this writer's pointer with collaborators, relative to the page it is over, at most once
 * per animation frame. Leaving the pages clears it, and drops a publish still waiting on a frame.
 */
function useSharedPointerHandlers(project: LocalProject | null) {
  const pointerFrame = useRef<number | null>(null);
  const latest = useRef<{ x: number; y: number; page: number } | null>(null);
  const publishPointer = (page: number) => (event: React.PointerEvent<HTMLElement>) => {
    if (!project || event.pointerType === "touch") return;
    const bounds = event.currentTarget.getBoundingClientRect();
    latest.current = {
      x: clampUnit((event.clientX - bounds.left) / bounds.width),
      y: clampUnit((event.clientY - bounds.top) / bounds.height),
      page,
    };
    if (pointerFrame.current !== null) return;
    pointerFrame.current = requestAnimationFrame(() => {
      pointerFrame.current = null;
      const pointer = latest.current;
      if (pointer) project.setPointer(pointer.x, pointer.y, pointer.page);
    });
  };
  const clearPointer = () => {
    latest.current = null;
    if (pointerFrame.current !== null) cancelAnimationFrame(pointerFrame.current);
    pointerFrame.current = null;
    project?.clearPointer();
  };
  return { publishPointer, clearPointer };
}

/**
 * The paragraph on the pointer's row that is horizontally nearest the pointer. A dual dialogue
 * pair puts two paragraphs on one row, so the row alone does not say which one is hovered: the
 * left gutter belongs to the left speech and the right margin to the right speech (#505).
 */
export const paragraphAtPointer = (container: HTMLElement, clientX: number, clientY: number) => {
  let nearest: HTMLElement | undefined;
  let nearestDistance = Number.POSITIVE_INFINITY;
  for (const element of container.querySelectorAll<HTMLElement>(".paragraph")) {
    const bounds = element.getBoundingClientRect();
    if (clientY < bounds.top || clientY > bounds.bottom) continue;
    const distance = Math.max(bounds.left - clientX, 0, clientX - bounds.right);
    if (distance < nearestDistance) {
      nearest = element;
      nearestDistance = distance;
    }
  }
  return nearest;
};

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

/** Shift+Arrow extends the read-only selection in Annotate mode; other modes edit the script. */
const screenplayKeyHandler =
  (annotating: boolean, editing: EditingHandlers) =>
  (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (annotating) extendAnnotationSelection(event);
    else editing.handleScreenplayKey(event);
  };

/** The end of the last page: the add-element button while writing, then the mode's hint. */
function LastPageEnd({
  mode,
  addAfterId,
  insertElement,
}: {
  mode: EditorMode;
  addAfterId: string | undefined;
  insertElement: EditingHandlers["insertElement"];
}) {
  return (
    <>
      {addAfterId !== undefined && (
        <button
          className="page-add-element"
          contentEditable={false}
          type="button"
          onClick={() => void insertElement(addAfterId, "action")}
        >
          <span>＋</span> Add screenplay element
        </button>
      )}
      <p className="writing-hint" contentEditable={false}>
        {editorModes[mode].description}
      </p>
    </>
  );
}

/** A page's paragraphs, with each dual-dialogue pair in two side-by-side columns. */
function PageParagraphs({
  page,
  context,
}: {
  page: ScreenplayParagraph[];
  context: ParagraphViewContext;
}) {
  return dualDialogueLayout(page).map((item) =>
    item.kind === "paragraph" ? (
      <ParagraphView key={item.paragraph.id} paragraph={item.paragraph} context={context} />
    ) : (
      <div className="dual-dialogue" key={`dual-${item.left[0].id}`}>
        {[item.left, item.right].map((speech) => (
          <div className="dual-dialogue__speech" key={speech[0].id}>
            {speech.map((paragraph) => (
              <ParagraphView key={paragraph.id} paragraph={paragraph} context={context} />
            ))}
          </div>
        ))}
      </div>
    ),
  );
}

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
  const sharedPointer = useSharedPointerHandlers(context.project);
  useNativeEditGuard(pageWrap, editing.guardNativeEdit);
  const { mode, isHistoryPreview } = context;
  const editable = mode === "write" && !isHistoryPreview;
  const annotating = mode === "annotate" && !isHistoryPreview;
  // Only writing adds elements, after the last live paragraph.
  const addAfterId = editable ? context.liveParagraphs.at(-1)?.id : undefined;
  const paragraphContext = { ...context, hoveredParagraphId };
  const continuations = singlePageMode ? [] : dialogueContinuations(pages);
  const numbers = pageNumbers(pages);

  const updateHoveredParagraph = (event: React.MouseEvent<HTMLElement>) => {
    const nextParagraphId =
      paragraphAtPointer(event.currentTarget, event.clientX, event.clientY)?.dataset.paragraphId ||
      null;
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
      onKeyDown={screenplayKeyHandler(annotating, editing)}
      onInput={editing.handleScreenplayInput}
      onCopy={editing.copyFormattedSelection}
      onPaste={editing.pastePlainOrScreenplayText}
      onCut={editing.cutFormattedSelection}
      onPointerLeave={sharedPointer.clearPointer}
    >
      {pages.map((page, pageIndex) => {
        const isLastPage = pageIndex === pages.length - 1;
        const continuation = continuations[pageIndex];
        return (
          <section
            className={pageClassName(mode, isHistoryPreview)}
            aria-label={`Editable screenplay page ${numbers[pageIndex]}`}
            data-page-number={numbers[pageIndex]}
            key={`page-${page.map((paragraph) => paragraph.id).join("-")}`}
            onPointerMove={sharedPointer.publishPointer(pageIndex)}
            onMouseMove={editable ? updateHoveredParagraph : undefined}
            onMouseLeave={() => setHoveredParagraphId(null)}
            onMouseUp={onMouseUp}
          >
            <span className="page-chrome" contentEditable={false}>
              <RemotePointers presences={context.presences} pageIndex={pageIndex} />
              <span className="page-number">{numbers[pageIndex]}.</span>
            </span>
            {continuation?.continuedCharacter && (
              <p className="dialogue-continued" contentEditable={false}>
                {continuation.continuedCharacter}
              </p>
            )}
            <div className="screenplay-page-text">
              <PageParagraphs page={page} context={paragraphContext} />
            </div>
            {continuation?.more && (
              <p className="dialogue-more" contentEditable={false}>
                (MORE)
              </p>
            )}
            {isLastPage && (
              <LastPageEnd
                mode={mode}
                addAfterId={addAfterId}
                insertElement={editing.insertElement}
              />
            )}
          </section>
        );
      })}
    </div>
  );
}
