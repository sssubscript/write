import type { ParagraphType } from "./fdx";

export type ClipboardParagraph = { type: ParagraphType; text: string };

const indentation: Partial<Record<ParagraphType, string>> = {
  character: "                    ",
  dialogue: "          ",
  parenthetical: "               ",
};

export const formatScreenplayClipboardText = (paragraphs: ClipboardParagraph[]) =>
  paragraphs
    .map((paragraph) => `${indentation[paragraph.type] || ""}${paragraph.text}`)
    .join("\n\n");

const htmlStyles: Partial<Record<ParagraphType, string>> = {
  character: "margin-left:205px;text-transform:uppercase",
  dialogue: "margin-left:100px",
  parenthetical: "margin-left:150px",
  transition: "text-align:right;text-transform:uppercase",
  "scene-heading": "text-transform:uppercase;margin-top:28px",
};

const escapeHtml = (value: string) =>
  value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export const formatScreenplayClipboardHtml = (paragraphs: ClipboardParagraph[]) =>
  paragraphs
    .map(
      (paragraph) =>
        `<div style="font:16px/1.25 'Courier New',monospace;white-space:pre-wrap;margin-bottom:16px;${htmlStyles[paragraph.type] || ""}">${escapeHtml(paragraph.text)}</div>`,
    )
    .join("");
