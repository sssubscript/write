import type * as Y from "yjs";
import type { ScreenplayParagraph } from "./fdx";
import { digest } from "./identity";
import type { EditOperation } from "./project_types";

/**
 * Where a paragraph goes relative to the paragraph `id` in `paragraphs` (in reading order):
 * `offset` 0 puts it before, 1 after. When `id` is missing it goes at the end.
 */
export const insertionIndex = (paragraphs: Y.Map<unknown>[], id: string, offset: 0 | 1) => {
  const index = paragraphs.findIndex((paragraph) => paragraph.get("id") === id);
  return index < 0 ? paragraphs.length : index + offset;
};

/** `paragraphs` with fresh ids, ready to insert. */
export const withNewIds = (paragraphs: Omit<ScreenplayParagraph, "id">[]): ScreenplayParagraph[] =>
  paragraphs.map((paragraph) => ({ id: crypto.randomUUID(), ...paragraph }));

/**
 * The insert operations that log `inserted`, placed in order after `afterId`: each one records
 * the paragraph before it, so the first follows `afterId` and the rest follow each other.
 */
export const insertOperations = (
  afterId: string,
  inserted: ScreenplayParagraph[],
  createdAt: string,
): Promise<EditOperation[]> =>
  Promise.all(
    inserted.map(async (paragraph, index) => ({
      id: crypto.randomUUID(),
      kind: "insert" as const,
      paragraphId: paragraph.id,
      after: await digest({ afterId: inserted[index - 1]?.id ?? afterId, paragraph }),
      createdAt,
    })),
  );
