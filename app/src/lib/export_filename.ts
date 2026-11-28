/**
 * Builds a download filename from a screenplay title. Unicode letters, digits,
 * and combining marks are kept; every other run of characters (spaces,
 * punctuation, path separators, control characters) becomes a single hyphen.
 */
export function exportFilename(title: string, extension: string): string {
  const stem = title
    .normalize("NFC")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  return `${stem || "screenplay"}.${extension}`;
}
