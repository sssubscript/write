import type { ScreenplayParagraph } from "./fdx";

/** The Scenes list label for a scene: its heading text, or a numbered fallback. */
export const sceneLabel = (paragraph: ScreenplayParagraph, index: number) =>
  paragraph.type === "scene-heading"
    ? paragraph.text.trim() || "Untitled scene"
    : `Scene ${index + 1}`;

/**
 * The Scenes list number for the scene at `index`: an imported scene number as written, or the
 * scene's position when the script has no imported numbers. Once any scene carries its own
 * number, a scene added in Write shows none instead of a position that could repeat or renumber
 * an imported one.
 */
export const sceneListNumber = (
  paragraph: ScreenplayParagraph,
  index: number,
  numbered: boolean,
) => paragraph.sceneNumber || (numbered ? "" : String(index + 1).padStart(2, "0"));
