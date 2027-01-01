import type { TitlePageLine } from "./fdx_title_page";

export type ParagraphType =
  | "scene-heading"
  | "action"
  | "character"
  | "parenthetical"
  | "dialogue"
  | "transition"
  | "shot"
  | "general"
  | "new-act"
  | "end-of-act"
  | "lyrics";

/** Text from `start` up to `end` (character offsets) that belongs to Final Draft revision set `revision`. */
export type RevisionRun = { start: number; end: number; revision: string };

/**
 * A page Final Draft locked for production (#459): its printed number, such as "12" or "12A",
 * starts at `offset` characters into this paragraph. `level` is Final Draft's lock level.
 */
export type LockedPage = { page: string; offset: number; level?: number };

/** A paragraph's horizontal alignment when it overrides its element's default (#460). */
export type ParagraphAlignment = "left" | "center" | "right" | "full";

/** Inline emphasis Final Draft stores in a `<Text>` run's `Style` attribute. */
export type TextStyle = "bold" | "italic" | "underline" | "strikeout" | "allcaps";

/** A range of a paragraph's text, `start` to `end`, with the styles it is shown in. */
export type StyledRun = { start: number; end: number; styles: TextStyle[] };

/**
 * Text Final Draft keeps as removed in revision set `revision` (`<DeletedText>`), shown struck
 * through at character offset `at` of the paragraph's text. It is not part of the text itself.
 */
export type DeletedRun = { at: number; text: string; revision: string };

export type ScreenplayParagraph = {
  id: string;
  type: ParagraphType;
  text: string;
  /** On a character paragraph: its speech stands beside the speech before it (dual dialogue). */
  dual?: boolean;
  /** The locked page that starts in this paragraph, from an imported Final Draft file. */
  lockedPage?: LockedPage;
  /** Final Draft's `StartsNewPage`: the paragraph always begins a new page. */
  startsNewPage?: boolean;
  /** Final Draft's `Alignment`, kept when the file sets it. */
  alignment?: ParagraphAlignment;
  /**
   * The Final Draft element type name of an imported paragraph whose type Write doesn't
   * support, such as `Cast List`. Such a paragraph is edited as Action and exported under
   * this name again; changing its type drops the name.
   */
  fdxType?: string;
  /**
   * A scene heading's own number from an imported Final Draft file (`Number`, such as `12A`).
   * Kept as written so locked and lettered numbers survive a round trip; absent when unnumbered.
   */
  sceneNumber?: string;
  /** Revised runs, in order and not overlapping; absent when no text is revised. */
  revisions?: RevisionRun[];
  /** Deleted revision text, in order of position; absent when there is none. */
  deletions?: DeletedRun[];
  /** A scene heading's title, from Final Draft's Scene Properties (#461). */
  sceneTitle?: string;
  /** A scene heading's summary, one line per summary paragraph (#461). */
  sceneSummary?: string;
  /** Styled ranges of `text`, sorted and non-overlapping; absent when the text is all plain. */
  styles?: StyledRun[];
};

/** A Final Draft production revision set, such as "Blue Rev." marked `*`. */
export type RevisionSet = { id: string; name: string; mark: string; color: string; style: string };

/** A script's revision sets and the one new edits belong to in Final Draft. */
export type RevisionSets = { activeSet: string | null; sets: RevisionSet[] };

/** A parsed Final Draft file: its paragraphs, the title and the rest of its title page, and its revision sets. */
export type FdxDocument = {
  paragraphs: ScreenplayParagraph[];
  /** The title the title page names, or null when it has none. */
  title: string | null;
  /** The title page text after the title. */
  titlePage: TitlePageLine[];
  /** Script notes, as Write notes on `paragraphs` (#457). */
  notes: FdxNote[];
  /** The revision sets the file defines, or null when it has none. */
  revisions: RevisionSets | null;
};

/**
 * A Final Draft script note as a Write note: its text, and the paragraph text range it marks.
 * `quote` is the marked text.
 */
export type FdxNote = {
  paragraphId: string;
  start: number;
  end: number;
  quote: string;
  body: string;
};

/** The title page an export writes: the script's title, then the rest kept from an import. */
export type ExportTitlePage = { title: string; lines: TitlePageLine[] };

/** A note to write back as a script note: its text and the range of its paragraph it marks. */
export type FdxExportNote = Pick<FdxNote, "paragraphId" | "start" | "end" | "body">;
