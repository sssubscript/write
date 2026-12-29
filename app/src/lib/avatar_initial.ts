const graphemes =
  typeof Intl !== "undefined" && "Segmenter" in Intl
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : null;

/**
 * The first user-perceived character of a name, upper-cased, for an avatar.
 * Slicing a UTF-16 string splits emoji surrogate pairs and drops combining
 * accents, so take the first grapheme (or code point when graphemes are unavailable).
 */
export function avatarInitial(name: string): string {
  const trimmed = name.trimStart();
  const first = graphemes
    ? (graphemes.segment(trimmed)[Symbol.iterator]().next().value?.segment ?? "")
    : (Array.from(trimmed)[0] ?? "");
  return first.toUpperCase();
}
