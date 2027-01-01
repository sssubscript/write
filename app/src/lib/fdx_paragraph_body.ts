import { deletedText } from "./fdx_revisions";
import { scriptNote } from "./fdx_script_notes";
import { normalizeStyledRuns, textRun, textRuns } from "./fdx_styled_runs";
import type {
  DeletedRun,
  FdxExportNote,
  RevisionRun,
  ScreenplayParagraph,
  StyledRun,
  TextStyle,
} from "./fdx_types";

/** What a paragraph's body is written from, with every offset clamped to its text. */
type BodyParts = {
  text: string;
  deleted: DeletedRun[];
  notes: FdxExportNote[];
  styled: StyledRun[];
  revised: RevisionRun[];
};

const clampTo = (length: number) => (value: number) => Math.max(0, Math.min(length, value));

const coveringRun = <T extends { start: number; end: number }>(
  runs: readonly T[],
  offset: number,
) => runs.find((run) => run.start <= offset && offset < run.end);

// A note that marks no text is placed after the paragraph's text.
const placedNote = (note: FdxExportNote, clamp: (value: number) => number, length: number) => {
  const start = clamp(note.start);
  const end = clamp(note.end);
  return end > start ? { ...note, start, end } : { ...note, start: length, end: length };
};

function bodyParts(paragraph: ScreenplayParagraph, notes: FdxExportNote[]): BodyParts {
  const { text, revisions = [], deletions = [] } = paragraph;
  const clamp = clampTo(text.length);
  return {
    text,
    deleted: deletions
      .filter((run) => run.text)
      .map((run) => ({ ...run, at: clamp(run.at) }))
      .sort((left, right) => left.at - right.at),
    notes: notes.map((note) => placedNote(note, clamp, text.length)),
    styled: normalizeStyledRuns(paragraph.styles, text.length) ?? [],
    revised: revisions
      .map((run) => ({ ...run, start: clamp(run.start), end: clamp(run.end) }))
      .filter((run) => run.revision && run.end > run.start),
  };
}

/** Every offset where a run, note or deletion starts or ends, in order. */
const boundariesOf = ({ text, deleted, notes, styled, revised }: BodyParts) =>
  [
    ...new Set([
      0,
      text.length,
      ...notes.flatMap((note) => [note.start, note.end]),
      ...styled.flatMap((run) => [run.start, run.end]),
      ...revised.flatMap((run) => [run.start, run.end]),
      ...deleted.map((run) => run.at),
    ]),
  ].sort((left, right) => left - right);

type PendingRun = { text: string; key: string; styles: readonly TextStyle[]; revision: string };

const emptyRun = (): PendingRun => ({ text: "", key: "", styles: [], revision: "" });

/**
 * Writes a paragraph's body piece by piece. Neighbouring pieces with the same styles and revision
 * stay one run unless a note or deletion sits at the boundary between them, so overlapping
 * revised ranges don't split a run in two.
 */
class BodyWriter {
  private body = "";
  private hasText = false;
  private run = emptyRun();

  constructor(private readonly parts: BodyParts) {}

  private flush() {
    if (!this.run.text) return;
    this.body += textRun(this.run.text, this.run.styles, this.run.revision || undefined);
    this.hasText = true;
    this.run = emptyRun();
  }

  private append(start: number, end: number) {
    const styles = coveringRun(this.parts.styled, start)?.styles ?? [];
    const revision = coveringRun(this.parts.revised, start)?.revision ?? "";
    const key = `${styles.join("+")}|${revision}`;
    if (this.run.text && this.run.key !== key) this.flush();
    this.run = { text: this.run.text + this.parts.text.slice(start, end), key, styles, revision };
  }

  /** Writes what sits at `start`, then the text from there up to `end` when there is any. */
  write(start: number, end: number | undefined) {
    const { deleted, notes } = this.parts;
    const deletedHere = deleted.filter((run) => run.at === start);
    if (deletedHere.length || notes.some((note) => note.start === start || note.end === start))
      this.flush();
    for (const run of deletedHere) this.body += deletedText(run);
    for (const note of notes) if (note.start === start) this.body += scriptNote(note.body);
    if (end !== undefined && end > start) this.append(start, end);
  }

  finish() {
    this.flush();
    // A paragraph whose text is all deleted still gets its (empty) <Text>.
    if (!this.hasText && this.parts.deleted.length) return `<Text></Text>${this.body}`;
    return this.body || "<Text></Text>";
  }
}

/**
 * A paragraph's <Text> runs with each note's <ScriptNote> just before the text it marks, split
 * so that text is a run of its own. A note that marks nothing comes after the paragraph's text.
 * Runs are also split where the text's styles or revision set change, each with its `Style` and
 * `RevisionID`, and where deleted revision text sits, which is written as <DeletedText> there.
 */
export function paragraphBody(paragraph: ScreenplayParagraph, notes: FdxExportNote[]) {
  if (!notes.length && !paragraph.revisions?.length && !paragraph.deletions?.length)
    return textRuns(paragraph);
  const parts = bodyParts(paragraph, notes);
  const boundaries = boundariesOf(parts);
  const writer = new BodyWriter(parts);
  for (const [index, start] of boundaries.entries()) writer.write(start, boundaries[index + 1]);
  return writer.finish();
}
