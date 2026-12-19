import type * as Y from "yjs";
import { paragraphText } from "./project_document";

/**
 * What deleting the paragraph `id` from `paragraphs` (in reading order) removes: its map, what it
 * held, and the id of the paragraph before it (itself when first), or null when it is missing or
 * is the only paragraph left.
 */
export const paragraphDeletion = (paragraphs: Y.Map<unknown>[], id: string) => {
  if (paragraphs.length <= 1) return null;
  const index = paragraphs.findIndex((paragraph) => paragraph.get("id") === id);
  if (index < 0) return null;
  const target = paragraphs[index];
  const previousValue = paragraphs[Math.max(0, index - 1)].get("id");
  return {
    target,
    previous: typeof previousValue === "string" ? previousValue : null,
    deleted: { id: target.get("id"), type: target.get("type"), text: paragraphText(target) },
  };
};
