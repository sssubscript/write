import type { ParagraphAlignment, ScreenplayParagraph } from "./fdx_types";

export const paragraphAlignments: readonly ParagraphAlignment[] = [
  "left",
  "center",
  "right",
  "full",
];

const alignmentOf = (value: string | null): ParagraphAlignment | undefined => {
  const alignment = value?.trim().toLowerCase();
  return paragraphAlignments.find((candidate) => candidate === alignment);
};

/** The layout attributes of `element` that Write keeps, set only when present. */
export const paragraphLayout = (element: Element): Partial<ScreenplayParagraph> => {
  const layout: Partial<ScreenplayParagraph> = {};
  if (element.getAttribute("StartsNewPage")?.trim().toLowerCase() === "yes")
    layout.startsNewPage = true;
  const alignment = alignmentOf(element.getAttribute("Alignment"));
  if (alignment) layout.alignment = alignment;
  return layout;
};

const finalDraftAlignment: Record<ParagraphAlignment, string> = {
  left: "Left",
  center: "Center",
  right: "Right",
  full: "Full",
};

export const layoutAttributes = (paragraph: ScreenplayParagraph) =>
  `${paragraph.alignment ? ` Alignment="${finalDraftAlignment[paragraph.alignment]}"` : ""}${
    paragraph.startsNewPage ? ' StartsNewPage="Yes"' : ""
  }`;
