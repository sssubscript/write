import type { ParagraphType, ScreenplayParagraph } from "./fdx_types";

export const paragraphTypes: { value: ParagraphType; label: string }[] = [
  { value: "scene-heading", label: "Scene heading" },
  { value: "action", label: "Action" },
  { value: "character", label: "Character" },
  { value: "dialogue", label: "Dialogue" },
  { value: "parenthetical", label: "Parenthetical" },
  { value: "transition", label: "Transition" },
  { value: "shot", label: "Shot" },
  { value: "general", label: "General" },
  { value: "new-act", label: "New act" },
  { value: "end-of-act", label: "End of act" },
  { value: "lyrics", label: "Lyrics" },
];

/** The name the page shows for a paragraph's type, keeping an imported Final Draft name. */
export const paragraphTypeLabel = (paragraph: Pick<ScreenplayParagraph, "type" | "fdxType">) =>
  (paragraph.type === "action" && paragraph.fdxType) ||
  paragraphTypes.find((item) => item.value === paragraph.type)?.label;

/** The types Tab and Shift+Tab cycle through; act breaks and lyrics are set from the menus. */
const typeOrder: ParagraphType[] = [
  "scene-heading",
  "action",
  "character",
  "dialogue",
  "parenthetical",
  "transition",
  "shot",
  "general",
];

export const nextParagraphType = (type: ParagraphType): ParagraphType => {
  switch (type) {
    case "scene-heading":
    case "transition":
    case "shot":
      return "action";
    case "character":
    case "parenthetical":
      return "dialogue";
    case "new-act":
      return "scene-heading";
    case "end-of-act":
      return "new-act";
    case "dialogue":
    case "general":
    case "action":
    case "lyrics":
      return "action";
  }
};

/** The element type after `type` (Tab), or before it when `step` is -1 (Shift+Tab). */
export const cycleParagraphType = (type: ParagraphType, step: 1 | -1 = 1): ParagraphType => {
  const index = typeOrder.indexOf(type);
  // Types outside the cycle step to its first or last type.
  if (index < 0) return typeOrder.at(step === 1 ? 0 : -1) as ParagraphType;
  return typeOrder[(index + step + typeOrder.length) % typeOrder.length];
};

const typeMap: Record<string, ParagraphType> = {
  "scene heading": "scene-heading",
  slugline: "scene-heading",
  action: "action",
  character: "character",
  parenthetical: "parenthetical",
  dialogue: "dialogue",
  transition: "transition",
  shot: "shot",
  general: "general",
  "new act": "new-act",
  "end of act": "end-of-act",
  lyrics: "lyrics",
};

const finalDraftType: Record<ParagraphType, string> = {
  "scene-heading": "Scene Heading",
  action: "Action",
  character: "Character",
  parenthetical: "Parenthetical",
  dialogue: "Dialogue",
  transition: "Transition",
  shot: "Shot",
  general: "General",
  "new-act": "New Act",
  "end-of-act": "End of Act",
  lyrics: "Lyrics",
};

// Final Draft's own names for its element types, matched without regard to case or spacing.
const typeKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

/** The paragraph type and, for a type Write doesn't support, the name to export it under. */
export function importedType(name: string | null): Pick<ScreenplayParagraph, "type" | "fdxType"> {
  const original = (name || "").trim().replace(/\s+/g, " ");
  const type = typeMap[typeKey(original || "Action")];
  return type ? { type } : { type: "action", fdxType: original };
}

/** The Final Draft element type to export `paragraph` under. */
export const exportedFdxType = (paragraph: Pick<ScreenplayParagraph, "type" | "fdxType">) =>
  paragraph.type === "action" && paragraph.fdxType
    ? paragraph.fdxType
    : finalDraftType[paragraph.type];
