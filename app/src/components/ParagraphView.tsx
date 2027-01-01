import { useLayoutEffect, useRef } from "react";
import { annotationSegments } from "../lib/annotation_ranges";
import type { EditorMode } from "../lib/editor_mode";
import {
  type ParagraphType,
  paragraphTypeLabel,
  paragraphTypes,
  type RevisionSets,
  type ScreenplayParagraph,
  type StyledRun,
  styledSegments,
} from "../lib/fdx";
import { syncLineBreakPlaceholder } from "../lib/line_break_placeholder";
import { paragraphPlaceholder } from "../lib/paragraph_placeholder";
import type { CollaboratorPresence, LocalProject, ProjectSnapshot } from "../lib/project";
import { anchoredAnnotation } from "../lib/project_annotations";
import { syncStyledText, textStyleCss } from "../lib/styled_text_dom";
import { styledDiffSegments } from "../lib/version_diff";
import { RemoteCaret } from "./RemotePresence";

type SignedAnnotation = ProjectSnapshot["annotations"][number];

export type ParagraphViewContext = {
  project: LocalProject | null;
  mode: EditorMode;
  isHistoryPreview: boolean;
  showAnnotations: boolean;
  annotations: SignedAnnotation[];
  liveParagraphs: ScreenplayParagraph[];
  /** The script's Final Draft revision sets, for the marks beside revised paragraphs. */
  revisionSets?: RevisionSets | null;
  presences: CollaboratorPresence[];
  activeParagraphId: string | null;
  hoveredParagraphId: string | null;
  setActiveParagraphId: (paragraphId: string | null) => void;
  selectText: (paragraph: ScreenplayParagraph, target: HTMLTextAreaElement) => void;
};

/** `text`, which starts at `offset` in its paragraph, with the paragraph's styled ranges shown. */
function StyledText({
  text,
  styles,
  offset = 0,
}: {
  text: string;
  styles: StyledRun[] | undefined;
  offset?: number;
}) {
  if (!styles?.length) return text;
  const shifted = styles.map((run) => ({
    ...run,
    start: run.start - offset,
    end: run.end - offset,
  }));
  return styledSegments(text, shifted).map((segment, index) =>
    segment.styles.length ? (
      <span
        data-text-style={segment.styles.join(" ")}
        style={textStyleCss(segment.styles)}
        key={`${index}-${segment.text}`}
      >
        {segment.text}
      </span>
    ) : (
      segment.text
    ),
  );
}

function AnnotationSegments({
  paragraph,
  marks,
}: {
  paragraph: ScreenplayParagraph;
  marks: SignedAnnotation[];
}) {
  let offset = 0;
  return annotationSegments(paragraph.text, marks.map(anchoredAnnotation)).map((segment, index) => {
    const start = offset;
    offset += segment.text.length;
    return (
      <span
        className={segment.kinds.map((kind) => `annotation-${kind}`).join(" ")}
        key={`${index}-${segment.text}`}
      >
        <StyledText text={segment.text} styles={paragraph.styles} offset={start} />
      </span>
    );
  });
}

function VersionDiff({
  live,
  historic,
}: {
  live: ScreenplayParagraph | undefined;
  historic: ScreenplayParagraph;
}) {
  const segments = styledDiffSegments(
    { text: live?.text || "", styles: live?.styles },
    { text: historic.text, styles: historic.styles },
  );
  return (
    <div className="version-diff" aria-label="Difference from current version">
      {segments.map((segment, index) => (
        <span
          className={`version-diff__${segment.type}`}
          data-text-style={segment.styles.length ? segment.styles.join(" ") : undefined}
          style={segment.styles.length ? textStyleCss(segment.styles) : undefined}
          title={
            segment.type === "restyled" ? "Styled differently from the current text" : undefined
          }
          key={`${index}-${segment.text}`}
        >
          {segment.text}
        </span>
      ))}
    </div>
  );
}

/** The element-type select's value for a paragraph that keeps an imported Final Draft type. */
const importedTypeOption = "fdx-imported";

function ElementTypeSelect({
  paragraph,
  context,
}: {
  paragraph: ScreenplayParagraph;
  context: ParagraphViewContext;
}) {
  // An imported Final Draft type Write doesn't support shows under its own name until changed.
  const importedName = paragraph.type === "action" ? paragraph.fdxType : undefined;
  return (
    <select
      className="element-type-select"
      contentEditable={false}
      aria-label={`Element type for ${paragraph.type} paragraph`}
      value={importedName ? importedTypeOption : paragraph.type}
      disabled={context.mode === "annotate" || context.isHistoryPreview}
      onChange={(event) => {
        void context.project?.changeParagraphType(
          paragraph.id,
          event.currentTarget.value as ParagraphType,
        );
      }}
    >
      {importedName && (
        <option value={importedTypeOption} disabled>
          {importedName}
        </option>
      )}
      {paragraphTypes.map((item) => (
        <option value={item.value} key={item.value}>
          {item.label}
        </option>
      ))}
    </select>
  );
}

function ParagraphEditor({
  paragraph,
  context,
  hasMarks,
}: {
  paragraph: ScreenplayParagraph;
  context: ParagraphViewContext;
  hasMarks: boolean;
}) {
  const editor = useRef<HTMLDivElement>(null);
  // Runs after every render, since React may replace the editor's children on any update.
  useLayoutEffect(() => {
    if (!editor.current) return;
    syncStyledText(editor.current, paragraph.text, paragraph.styles);
    syncLineBreakPlaceholder(editor.current);
  });
  return (
    <div
      ref={editor}
      className={hasMarks ? "paragraph-editor has-annotation-backdrop" : "paragraph-editor"}
      data-paragraph-id={paragraph.id}
      tabIndex={0}
      aria-label={`${paragraph.type} paragraph`}
      data-placeholder={paragraphPlaceholder(
        paragraph.type,
        paragraph.id === context.activeParagraphId,
      )}
      onFocus={() => context.setActiveParagraphId(paragraph.id)}
      onBlur={() => {
        context.setActiveParagraphId(null);
        void context.project?.commitParagraph(paragraph.id);
      }}
    >
      {paragraph.text}
    </div>
  );
}

function ParagraphBody({
  paragraph,
  context,
  hasMarks,
}: {
  paragraph: ScreenplayParagraph;
  context: ParagraphViewContext;
  hasMarks: boolean;
}) {
  if (context.isHistoryPreview) {
    const live = context.liveParagraphs.find((item) => item.id === paragraph.id);
    return <VersionDiff live={live} historic={paragraph} />;
  }
  if (context.mode === "write")
    return <ParagraphEditor paragraph={paragraph} context={context} hasMarks={hasMarks} />;
  return (
    <textarea
      aria-label={`${paragraph.type} paragraph`}
      data-paragraph-id={paragraph.id}
      value={paragraph.text}
      readOnly
      rows={Math.max(1, paragraph.text.split("\n").length)}
      onMouseUp={(event) => context.selectText(paragraph, event.currentTarget)}
    />
  );
}

const visibleMarksFor = (paragraph: ScreenplayParagraph, context: ParagraphViewContext) => {
  if (context.mode === "write" && !context.showAnnotations) return [];
  return context.annotations.filter((entry) => entry.payload.paragraphId === paragraph.id);
};

const paragraphClassName = (paragraph: ScreenplayParagraph, context: ParagraphViewContext) =>
  `paragraph paragraph-${paragraph.type}${
    paragraph.alignment ? ` paragraph--align-${paragraph.alignment}` : ""
  }${paragraph.startsNewPage ? " paragraph--page-break" : ""}${
    paragraph.id === context.activeParagraphId ? " is-active" : ""
  }${paragraph.id === context.hoveredParagraphId ? " is-hovered" : ""}`;

function SignedMark({ count }: { count: number }) {
  return (
    <span
      className="signed-mark"
      contentEditable={false}
      title={`${count} signed annotation${count === 1 ? "" : "s"}`}
    >
      ✦
    </span>
  );
}

/**
 * The revision set to mark a revised paragraph with: of the sets its text belongs to, the one
 * listed last, as Final Draft lists sets oldest first. Null when no text is revised.
 */
export const paragraphRevisionSet = (
  paragraph: ScreenplayParagraph,
  revisionSets: RevisionSets | null | undefined,
) => {
  const ids = new Set(paragraph.revisions?.map((run) => run.revision));
  if (!ids.size) return null;
  const sets = revisionSets?.sets.filter((set) => ids.has(set.id)) ?? [];
  const id = [...ids].at(-1) ?? "";
  return sets.at(-1) ?? { id, name: `Revision ${id}`, mark: "*", color: "", style: "" };
};

function RevisionMark({
  paragraph,
  context,
}: {
  paragraph: ScreenplayParagraph;
  context: ParagraphViewContext;
}) {
  const set = paragraphRevisionSet(paragraph, context.revisionSets);
  if (!set) return null;
  return (
    <span className="revision-mark" contentEditable={false} title={set.name || "Revised"}>
      {set.mark || "*"}
    </span>
  );
}

/** A numbered scene heading's number in both page margins, as Final Draft prints it. */
function SceneNumbers({ number }: { number: string }) {
  return (
    <>
      <span className="scene-number scene-number--left" contentEditable={false} aria-hidden="true">
        {number}
      </span>
      <span className="scene-number scene-number--right" contentEditable={false} aria-hidden="true">
        {number}
      </span>
    </>
  );
}

export function ParagraphView({
  paragraph,
  context,
}: {
  paragraph: ScreenplayParagraph;
  context: ParagraphViewContext;
}) {
  const marks = visibleMarksFor(paragraph, context);
  const hasMarks = marks.length > 0;
  const selectable = context.mode === "annotate" && !context.isHistoryPreview;
  return (
    <div
      className={paragraphClassName(paragraph, context)}
      data-paragraph-id={paragraph.id}
      id={`paragraph-${paragraph.id}`}
    >
      <span className="element-type-placeholder" contentEditable={false} aria-hidden="true">
        {paragraphTypeLabel(paragraph)}
      </span>
      {paragraph.type === "scene-heading" && paragraph.sceneNumber && (
        <SceneNumbers number={paragraph.sceneNumber} />
      )}
      <ElementTypeSelect paragraph={paragraph} context={context} />
      {hasMarks && (
        <div className="annotation-backdrop" contentEditable={false} aria-hidden="true">
          <AnnotationSegments paragraph={paragraph} marks={marks} />
        </div>
      )}
      <ParagraphBody paragraph={paragraph} context={context} hasMarks={hasMarks} />
      {selectable && (
        <div
          className="annotation-selectable"
          data-paragraph-id={paragraph.id}
          aria-label={`${paragraph.type} paragraph`}
        >
          {hasMarks ? (
            <AnnotationSegments paragraph={paragraph} marks={marks} />
          ) : (
            <StyledText text={paragraph.text} styles={paragraph.styles} />
          )}
        </div>
      )}
      {context.presences.map(
        (presence) =>
          presence.cursor?.paragraphId === paragraph.id && (
            <RemoteCaret
              key={`caret-${presence.clientId}`}
              presence={presence}
              text={paragraph.text}
            />
          ),
      )}
      {hasMarks && <SignedMark count={marks.length} />}
      <RevisionMark paragraph={paragraph} context={context} />
    </div>
  );
}
