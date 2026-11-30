import type * as Y from "yjs";

/**
 * Paragraph order. Each paragraph `Y.Map` carries an `order` string key, and the document reads its
 * paragraphs sorted by that key, so moving a paragraph only rewrites its key and keeps its shared
 * `Y.Text` (and any collaborator's concurrent edits to it). Equal keys, which two peers inserting at
 * the same spot can produce, fall back to the paragraphs' position in the shared array, which is the
 * same on every peer.
 *
 * Paragraphs without a key (documents written before keys existed) sort right after the keyed
 * paragraph that precedes them in the array, so an unkeyed document reads in array order.
 */

export type ParagraphStore = Y.Array<Y.Map<unknown>>;

export const ORDER_FIELD = "order";

// Digits in ASCII order, so plain string comparison orders keys.
const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

const orderOf = (paragraph: Y.Map<unknown>) => {
  const value = paragraph.get(ORDER_FIELD);
  return typeof value === "string" && value ? value : null;
};

// The midpoint of two digit strings read as fractions (`lower` < `upper`, no trailing "0").
const midpoint = (lower: string, upper: string | null): string => {
  if (upper !== null) {
    let shared = 0;
    while ((lower[shared] ?? DIGITS[0]) === upper[shared]) shared++;
    if (shared > 0)
      return upper.slice(0, shared) + midpoint(lower.slice(shared), upper.slice(shared));
  }
  const low = lower ? DIGITS.indexOf(lower[0]) : 0;
  const high = upper !== null ? DIGITS.indexOf(upper[0]) : DIGITS.length;
  if (high - low > 1) return DIGITS[Math.round((low + high) / 2)];
  if (upper && upper.length > 1) return upper.slice(0, 1);
  return DIGITS[low] + midpoint(lower.slice(1), null);
};

/** A key that sorts strictly between `lower` and `upper` (either may be null for an open end). */
export const orderKeyBetween = (lower: string | null, upper: string | null) => {
  if (upper !== null && lower !== null && lower >= upper) return midpoint(lower, null);
  return midpoint(lower ?? "", upper);
};

/** `count` increasing keys strictly between `lower` and `upper`, kept short by bisecting. */
export const orderKeysBetween = (
  lower: string | null,
  upper: string | null,
  count: number,
): string[] => {
  if (count <= 0) return [];
  const half = Math.floor(count / 2);
  const middle = orderKeyBetween(lower, upper);
  return [
    ...orderKeysBetween(lower, middle, half),
    middle,
    ...orderKeysBetween(middle, upper, count - half - 1),
  ];
};

type Entry = { paragraph: Y.Map<unknown>; key: string; index: number };

/** The paragraphs in reading order. */
export const orderedParagraphs = (store: ParagraphStore) => {
  let inherited = "";
  const entries: Entry[] = store.toArray().map((paragraph, index) => {
    inherited = orderOf(paragraph) ?? inherited;
    return { paragraph, key: inherited, index };
  });
  entries.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.index - b.index));
  return entries.map((entry) => entry.paragraph);
};

/** Gives every unkeyed paragraph a key that keeps it where it reads now. Returns how many. */
export const assignMissingOrderKeys = (store: ParagraphStore) => {
  const ordered = orderedParagraphs(store);
  let assigned = 0;
  let start = 0;
  while (start < ordered.length) {
    if (orderOf(ordered[start])) {
      start++;
      continue;
    }
    let end = start;
    while (end < ordered.length && !orderOf(ordered[end])) end++;
    const lower = start > 0 ? orderOf(ordered[start - 1]) : null;
    let upper: string | null = null;
    for (let next = end; next < ordered.length && upper === null; next++) {
      const key = orderOf(ordered[next]);
      if (key && (lower === null || key > lower)) upper = key;
    }
    const keys = orderKeysBetween(lower, upper, end - start);
    for (let offset = 0; offset < keys.length; offset++)
      ordered[start + offset].set(ORDER_FIELD, keys[offset]);
    assigned += keys.length;
    start = end;
  }
  return assigned;
};

/** Sets increasing keys on paragraph maps about to be appended to an empty store. */
export const withOrderKeys = (paragraphs: Y.Map<unknown>[]) => {
  const keys = orderKeysBetween(null, null, paragraphs.length);
  paragraphs.forEach((paragraph, index) => {
    paragraph.set(ORDER_FIELD, keys[index]);
  });
  return paragraphs;
};

/**
 * Inserts `paragraph` so it reads at `position` in reading order (the end when out of range).
 * It goes into the array right after its reading-order predecessor, so peers without keys and
 * equal-key tie-breaks still place it next to that paragraph.
 */
export const insertParagraphAt = (
  store: ParagraphStore,
  position: number,
  paragraph: Y.Map<unknown>,
) => {
  assignMissingOrderKeys(store);
  const ordered = orderedParagraphs(store);
  const at = Math.max(0, Math.min(position, ordered.length));
  const previous = at > 0 ? ordered[at - 1] : null;
  const next = at < ordered.length ? ordered[at] : null;
  paragraph.set(
    ORDER_FIELD,
    orderKeyBetween(previous && orderOf(previous), next && orderOf(next)),
  );
  const arrayIndex = previous ? store.toArray().indexOf(previous) + 1 : 0;
  store.insert(arrayIndex, [paragraph]);
};
