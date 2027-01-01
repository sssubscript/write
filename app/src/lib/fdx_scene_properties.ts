import type { ScreenplayParagraph } from "./fdx_types";
import { childrenNamed, escapeXml, paragraphText, textParagraphs } from "./fdx_xml";

/**
 * A scene heading's `Number` and the title and summary in its <SceneProperties>, leaving out
 * empty ones.
 */
export function sceneProperties(
  heading: Element,
): Pick<ScreenplayParagraph, "sceneNumber" | "sceneTitle" | "sceneSummary"> {
  const number = heading.getAttribute("Number")?.trim();
  const numbered = number ? { sceneNumber: number } : {};
  const [properties] = childrenNamed(heading, "sceneproperties");
  if (!properties) return numbered;
  const title = properties.getAttribute("Title")?.trim();
  const summary = childrenNamed(properties, "summary")
    .flatMap((block) => childrenNamed(block, "paragraph"))
    .map(paragraphText)
    .join("\n")
    .trim();
  return {
    ...numbered,
    ...(title && { sceneTitle: title }),
    ...(summary && { sceneSummary: summary }),
  };
}

/** The `Number` attribute for a numbered scene heading, or nothing. */
export const numberAttribute = (paragraph: ScreenplayParagraph) =>
  paragraph.type === "scene-heading" && paragraph.sceneNumber
    ? ` Number="${escapeXml(paragraph.sceneNumber)}"`
    : "";

/** A scene heading's <SceneProperties>, or nothing when it has no title or summary. */
export function serializeSceneProperties(paragraph: ScreenplayParagraph) {
  if (paragraph.type !== "scene-heading") return "";
  const title = paragraph.sceneTitle?.trim();
  const summary = paragraph.sceneSummary?.trim();
  if (!title && !summary) return "";
  const titleAttribute = title ? ` Title="${escapeXml(title)}"` : "";
  const summaryElement = summary ? `<Summary>${textParagraphs(summary)}</Summary>` : "";
  return `<SceneProperties${titleAttribute}>${summaryElement}</SceneProperties>`;
}
