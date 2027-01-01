import { dualDialogueLayout } from "./dual_dialogue";
import { layoutAttributes, paragraphLayout } from "./fdx_layout";
import {
  attachLockedPages,
  lockedPageElements,
  serializeLockedPages,
} from "./fdx_locked_pages";
import { paragraphBody } from "./fdx_paragraph_body";
import { exportedFdxType, importedType } from "./fdx_paragraph_types";
import {
  paragraphDeletions,
  paragraphRevisions,
  parseRevisionSets,
  serializeRevisionSets,
} from "./fdx_revisions";
import { numberAttribute, sceneProperties, serializeSceneProperties } from "./fdx_scene_properties";
import { type ParsedParagraph, paragraphNotes, placeNotes } from "./fdx_script_notes";
import { styledParagraphText } from "./fdx_styled_runs";
import { readTitlePage, serializeTitlePage } from "./fdx_title_page";
import type {
  ExportTitlePage,
  FdxDocument,
  FdxExportNote,
  RevisionSets,
  ScreenplayParagraph,
} from "./fdx_types";
import { childrenNamed, escapeXml } from "./fdx_xml";

export { decodeFdx } from "./fdx_encoding";
export { paragraphAlignments } from "./fdx_layout";
export {
  cycleParagraphType,
  exportedFdxType,
  nextParagraphType,
  paragraphTypeLabel,
  paragraphTypes,
} from "./fdx_paragraph_types";
export {
  normalizeStyledRuns,
  parseStyleAttribute,
  sliceStyledRuns,
  styledSegments,
  textStyles,
} from "./fdx_styled_runs";
export type {
  DeletedRun,
  ExportTitlePage,
  FdxDocument,
  FdxExportNote,
  FdxNote,
  LockedPage,
  ParagraphAlignment,
  ParagraphType,
  RevisionRun,
  RevisionSet,
  RevisionSets,
  ScreenplayParagraph,
  StyledRun,
  TextStyle,
} from "./fdx_types";
export { xmlSafeText } from "./fdx_xml";

const id = () => crypto.randomUUID();

type ContentParagraph = { element: Element; dual: boolean };

// Final Draft writes dual dialogue either directly under <Content> or wrapped in an
// untyped <Paragraph>; in both cases the speeches are the inner paragraphs, in order,
// and the second character starts the speech printed beside the first.
const dualDialogueParagraphs = (block: Element): ContentParagraph[] => {
  let characters = 0;
  return childrenNamed(block, "paragraph").map((element) => {
    const isCharacter = (element.getAttribute("Type") || "").trim().toLowerCase() === "character";
    if (isCharacter) characters += 1;
    return { element, dual: isCharacter && characters === 2 };
  });
};

function contentParagraphs(element: Element): ContentParagraph[] {
  const name = element.localName.toLowerCase();
  if (name === "dualdialogue") return dualDialogueParagraphs(element);
  if (name !== "paragraph") return [];
  const dual = childrenNamed(element, "dualdialogue");
  if (dual.length === 0) return [{ element, dual: false }];
  return dual.flatMap(dualDialogueParagraphs);
}

export function parseFdx(xml: string): ScreenplayParagraph[] {
  return parseFdxDocument(xml).paragraphs;
}

/** A Final Draft file's paragraphs, title page and revision sets. */
export function parseFdxDocument(xml: string): FdxDocument {
  const document = new DOMParser().parseFromString(xml, "application/xml");
  if (
    document.querySelector("parsererror") ||
    document.documentElement.localName !== "FinalDraft"
  ) {
    throw new Error("This file is not a valid Final Draft document.");
  }

  const root = document.documentElement;
  const { title, lines } = readTitlePage(root);
  const content = childrenNamed(root, "content")[0];
  const revisions = parseRevisionSets(childrenNamed(root, "revisions")[0]);
  const { paragraphs, notes } = content ? readParagraphs(content) : { paragraphs: [], notes: [] };
  return { paragraphs, title, titlePage: lines, notes, revisions };
}

function parseParagraph(element: Element): ParsedParagraph {
  const { text, styles } = styledParagraphText(element);
  const revisions = paragraphRevisions(element);
  const deletions = paragraphDeletions(element);
  const paragraph: ScreenplayParagraph = {
    id: id(),
    ...importedType(element.getAttribute("Type")),
    text,
    ...(styles && { styles }),
    ...paragraphLayout(element),
    ...(revisions.length ? { revisions } : {}),
    ...(deletions.length ? { deletions } : {}),
  };
  return {
    paragraph:
      paragraph.type === "scene-heading"
        ? { ...paragraph, ...sceneProperties(element) }
        : paragraph,
    notes: paragraphNotes(element, paragraph),
  };
}

function readParagraphs(content: Element) {
  // File UUIDs are ignored: hand-edited or merged files often repeat them, and
  // duplicate ids make edits land in the wrong paragraph.
  const parsed = Array.from(content.children)
    .flatMap(contentParagraphs)
    .map(({ element, dual }) => {
      const result = parseParagraph(element);
      if (dual) result.paragraph.dual = true;
      return result;
    });
  const all = parsed.map(({ paragraph }) => paragraph);
  attachLockedPages(all, lockedPageElements(content.ownerDocument.documentElement));
  const paragraphs = all.filter((paragraph, index) => {
    if (paragraph.text.trim() || paragraph.type !== "action") return true;
    // A dropped blank paragraph hands its locked page to the next paragraph.
    const next = all[index + 1];
    if (paragraph.lockedPage && next && !next.lockedPage)
      next.lockedPage = { ...paragraph.lockedPage, offset: 0 };
    return false;
  });
  return { paragraphs, notes: placeNotes(parsed, paragraphs) };
}

export function serializeFdx(
  paragraphs: ScreenplayParagraph[],
  titlePage?: ExportTitlePage,
  notes: FdxExportNote[] = [],
  revisions?: RevisionSets | null,
) {
  const notesByParagraph = new Map<string, FdxExportNote[]>();
  for (const note of notes) {
    if (!note.body.trim()) continue;
    notesByParagraph.set(note.paragraphId, [
      ...(notesByParagraph.get(note.paragraphId) ?? []),
      note,
    ]);
  }
  const serializeParagraph = (paragraph: ScreenplayParagraph, indent: string) =>
    `${indent}<Paragraph${layoutAttributes(paragraph)}${numberAttribute(paragraph)} Type="${escapeXml(exportedFdxType(paragraph))}" UUID="${escapeXml(paragraph.id)}">${serializeSceneProperties(paragraph)}${paragraphBody(paragraph, notesByParagraph.get(paragraph.id) ?? [])}</Paragraph>`;
  const body = dualDialogueLayout(paragraphs)
    .map((item) =>
      item.kind === "paragraph"
        ? serializeParagraph(item.paragraph, "    ")
        : [
            "    <Paragraph>",
            "      <DualDialogue>",
            ...[...item.left, ...item.right].map((paragraph) =>
              serializeParagraph(paragraph, "        "),
            ),
            "      </DualDialogue>",
            "    </Paragraph>",
          ].join("\n"),
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n<FinalDraft DocumentType="Script" Version="3">\n  <Content>\n${body}\n  </Content>\n${titlePage ? serializeTitlePage(titlePage.title, titlePage.lines, escapeXml) : ""}${serializeLockedPages(paragraphs)}${serializeRevisionSets(revisions)}</FinalDraft>\n`;
}

export const blankParagraph = (): ScreenplayParagraph => ({
  id: id(),
  type: "scene-heading",
  text: "",
});
