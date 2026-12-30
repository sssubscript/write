import type * as Y from "yjs";
import type { RevisionSet, RevisionSets } from "./fdx";
import { parseStoredTitlePage, untitledScreenplay } from "./fdx_title_page";
import { parseStoredGenres } from "./project_document";

/** Changes to a script's details; a field left undefined keeps its stored value. */
export interface DetailChanges {
  logline?: string;
  genres?: string[];
}

const defaultTitle = untitledScreenplay;

/** The title a script saves: `title` trimmed, or the default when that leaves it blank. */
export const savedTitle = (title: string) => title.trim() || defaultTitle;

/**
 * The title, logline, genres and imported title page stored in a project's `meta` map, with
 * defaults for missing ones.
 */
export const readDetails = (meta: Y.Map<string>) => ({
  title: meta.get("title") || defaultTitle,
  logline: meta.get("logline") || "",
  genres: parseStoredGenres(meta.get("genres")),
  titlePage: parseStoredTitlePage(meta.get("titlePage")),
});

/** Whether `changes` names any field to save. */
export const hasDetailChanges = ({ logline, genres }: DetailChanges) =>
  logline !== undefined || genres !== undefined;

/** Writes only the fields `changes` names, so a collaborator's newer value for the others is kept. */
export const writeDetails = (meta: Y.Map<string>, { logline, genres }: DetailChanges) => {
  if (logline !== undefined) meta.set("logline", logline.trim());
  if (genres !== undefined) meta.set("genres", JSON.stringify(genres));
};

const revisionsKey = "revisions";

const isRevisionSet = (value: unknown): value is RevisionSet =>
  !!value &&
  typeof value === "object" &&
  ["id", "name", "mark", "color", "style"].every(
    (key) => typeof (value as Record<string, unknown>)[key] === "string",
  );

/** The Final Draft revision sets an imported script carries, or null when it has none. */
export const readRevisionSets = (meta: Y.Map<string>): RevisionSets | null => {
  const stored = meta.get(revisionsKey);
  if (!stored) return null;
  try {
    const value = JSON.parse(stored) as Partial<RevisionSets>;
    const sets = Array.isArray(value.sets) ? value.sets.filter(isRevisionSet) : [];
    const activeSet = typeof value.activeSet === "string" ? value.activeSet : null;
    return { activeSet, sets };
  } catch {
    return null;
  }
};

/** Stores `revisions`, or clears them for a script without revision sets. */
export const writeRevisionSets = (
  meta: Y.Map<string>,
  revisions: RevisionSets | null | undefined,
) => {
  if (revisions) meta.set(revisionsKey, JSON.stringify(revisions));
  else meta.delete(revisionsKey);
};
