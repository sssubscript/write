import type { ScreenplayParagraph } from "./fdx";

/** The Scenes list label for a scene: its heading text, or a numbered fallback. */
export const sceneLabel = (paragraph: ScreenplayParagraph, index: number) =>
  paragraph.type === "scene-heading"
    ? paragraph.text.trim() || "Untitled scene"
    : `Scene ${index + 1}`;
