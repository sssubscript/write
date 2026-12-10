import { canonical, legacyCanonical } from "./identity_encoding";
import type { Signed } from "./identity_types";

const noteTextFields = ["paragraphId", "quote", "body", "kind"] as const;

const looksLikeNote = (value: Record<string, unknown>) =>
  noteTextFields.every((field) => typeof value[field] === "string") && value.kind !== "replace";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const mapEntries = (value: Record<string, unknown>, map: (entry: unknown) => unknown) =>
  Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, map(entry)]));

/**
 * Before #174, notes other than replacements were signed with `"replacement":undefined`, which a
 * JSON round trip drops. Puts that key back on every such note so the legacy bytes can be rebuilt.
 */
const withLegacyReplacement = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(withLegacyReplacement);
  if (!isRecord(value)) return value;
  const record = mapEntries(value, withLegacyReplacement);
  if (looksLikeNote(record) && !("replacement" in record)) record.replacement = undefined;
  return record;
};

/** Every byte form this entry may have been signed as, newest first and without repeats. */
export const signedForms = <T>(entry: Signed<T>) => {
  const { id, name } = entry.author;
  const messages = [{ author: { id, name }, payload: entry.payload }, entry.payload];
  return [
    ...new Set(
      messages.flatMap((message) => [
        canonical(message),
        legacyCanonical(message),
        legacyCanonical(withLegacyReplacement(message)),
      ]),
    ),
  ];
};
