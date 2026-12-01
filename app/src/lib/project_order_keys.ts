import type * as Y from "yjs";

/**
 * Order keys: digit strings read as fractions, so plain string comparison sorts them and a key can
 * always be made between two others. See `project_paragraph_order.ts` for how paragraphs use them.
 */

export const ORDER_FIELD = "order";

// Digits in ASCII order, so plain string comparison orders keys.
const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

export const orderOf = (paragraph: Y.Map<unknown> | undefined) => {
  const value = paragraph?.get(ORDER_FIELD);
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

const isAbove = (key: string, lower: string | null) => lower === null || key > lower;

// Whether `key` can stay where it is, after the last kept key `lower` and before the next item's
// key. A next key that is in order but not above this one means this key is the misplaced one.
const keyFitsBetween = (key: string, lower: string | null, next: string | null) => {
  if (!isAbove(key, lower)) return false;
  return next === null || !isAbove(next, lower) || next > key;
};

// Gives `items` increasing keys between `lower` and `upper`, returning how many changed.
const assignKeys = (items: Y.Map<unknown>[], lower: string | null, upper: string | null) => {
  const keys = orderKeysBetween(lower, upper, items.length);
  let changed = 0;
  items.forEach((item, offset) => {
    if (orderOf(item) === keys[offset]) return;
    item.set(ORDER_FIELD, keys[offset]);
    changed++;
  });
  return changed;
};

/**
 * Gives `items` strictly increasing keys, keeping every key that already fits where it is.
 * Returns how many keys changed.
 */
export const fitOrderKeys = (items: Y.Map<unknown>[]) => {
  let changed = 0;
  let lower: string | null = null;
  let runStart = 0;
  for (let index = 0; index < items.length; index++) {
    const key = orderOf(items[index]);
    if (key === null || !keyFitsBetween(key, lower, orderOf(items[index + 1]))) continue;
    changed += assignKeys(items.slice(runStart, index), lower, key);
    lower = key;
    runStart = index + 1;
  }
  return changed + assignKeys(items.slice(runStart), lower, null);
};

/** Gives freshly built `maps` increasing keys from scratch. */
export const assignFreshKeys = (maps: Y.Map<unknown>[]) => {
  const keys = orderKeysBetween(null, null, maps.length);
  maps.forEach((map, index) => {
    map.set(ORDER_FIELD, keys[index]);
  });
};
