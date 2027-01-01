import * as Y from "yjs";
import type { StyledRun, TextStyle } from "./fdx";
import { carryJoinedRevisions } from "./project_document_revisions";
import {
  carryJoinedStyles,
  restyleYTextRange,
  setYTextStyle,
  yTextRangeHasStyle,
} from "./project_document_styles";
import type { ParagraphJoin } from "./project_pending_edits";

/** A range of one paragraph's text that a style command applies to. */
export type StyleRange = { paragraphId: string; start: number; end: number };

type StyleTarget = { text: Y.Text; start: number; end: number };

/** What the style commands need from the project they edit. */
export type TextStyleHost = {
  paragraphById: (id: string) => Y.Map<unknown> | undefined;
  /** Applies `edit` as one local, undoable document change. */
  transact: (edit: () => void) => void;
  endUndoStep: () => void;
  markActivity: () => void;
};

const sharedText = (paragraph: Y.Map<unknown> | undefined) => {
  const text = paragraph?.get("text");
  return text instanceof Y.Text ? text : undefined;
};

/** Inline style commands on a project's shared paragraph texts. */
export class ProjectTextStyles {
  constructor(private readonly host: TextStyleHost) {}

  /** The ranges' shared texts, leaving out empty ranges and paragraphs that are gone. */
  private targets(ranges: readonly StyleRange[]): StyleTarget[] {
    return ranges.flatMap(({ paragraphId, start, end }) => {
      const text = sharedText(this.host.paragraphById(paragraphId));
      return text && end > start ? [{ text, start, end }] : [];
    });
  }

  /** See `LocalProject.toggleStyle`. */
  toggle(ranges: readonly StyleRange[], style: TextStyle) {
    const targets = this.targets(ranges);
    if (!targets.length) return null;
    const on = !targets.every(({ text, start, end }) =>
      yTextRangeHasStyle(text, start, end, style),
    );
    this.host.endUndoStep();
    this.host.transact(() => {
      for (const { text, start, end } of targets) setYTextStyle(text, start, end, style, on);
    });
    this.host.endUndoStep();
    this.host.markActivity();
    return on;
  }

  /** See `LocalProject.restyleParagraphRange`. */
  restyleRange(id: string, start: number, end: number, runs?: readonly StyledRun[]) {
    const text = sharedText(this.host.paragraphById(id));
    if (text) this.host.transact(() => restyleYTextRange(text, start, end, runs));
  }

  /** Gives text a join moved into paragraph `id` the styles and revision sets it had. */
  carryJoined(id: string, join: ParagraphJoin) {
    const target = this.host.paragraphById(id);
    const source = this.host.paragraphById(join.paragraphId);
    if (!target || !source) return;
    this.host.transact(() => {
      carryJoinedStyles(target, source, join);
      carryJoinedRevisions(target, source, join);
    });
  }
}
