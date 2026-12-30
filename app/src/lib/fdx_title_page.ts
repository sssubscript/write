/** The title a script has until it is named, which a title page leaves out. */
export const untitledScreenplay = "Untitled screenplay";

/** One paragraph of a Final Draft title page, with its `Alignment` when the file gives one. */
export type TitlePageLine = { text: string; alignment?: string };

/** What an imported title page holds: the script title, when it names one, and the rest of its text. */
export type ImportedTitlePage = { title: string | null; lines: TitlePageLine[] };

/** Text of a paragraph's `<Text>` runs, joined. */
const paragraphText = (paragraph: Element) =>
  Array.from(paragraph.children)
    .filter((child) => child.localName.toLowerCase() === "text")
    .map((child) => child.textContent || "")
    .join("");

const childNamed = (element: Element, name: string) =>
  Array.from(element.children).find((child) => child.localName.toLowerCase() === name);

const readLine = (paragraph: Element): TitlePageLine => {
  const alignment = paragraph.getAttribute("Alignment")?.trim();
  const text = paragraphText(paragraph);
  return alignment ? { text, alignment } : { text };
};

// "by", "Written by", "Screenplay by", "Story and teleplay by": the credit that follows a title.
const creditLine =
  /^(?:(?:written|screenplay|story|teleplay|adapted|created)(?:\s+(?:and|&)\s+\w+)?\s+)?by\b/i;

const isCentered = (line: TitlePageLine) => line.alignment?.toLowerCase() === "center";

const isTitleLine = (line: TitlePageLine) =>
  isCentered(line) && line.text.trim() !== "" && !creditLine.test(line.text.trim());

/**
 * Splits title page lines into the title and the rest. The title is the first run of centered,
 * non-blank lines before a blank line or a credit such as "by", joined with spaces; blank lines
 * before it are layout and are dropped with it.
 */
export function splitTitlePage(lines: TitlePageLine[]): ImportedTitlePage {
  let start = 0;
  while (start < lines.length && !lines[start].text.trim()) start++;
  let end = start;
  while (end < lines.length && isTitleLine(lines[end])) end++;
  if (end === start) return { title: null, lines };
  const title = lines
    .slice(start, end)
    .map((line) => line.text.trim().replace(/\s+/g, " "))
    .join(" ");
  return { title, lines: lines.slice(end) };
}

/** Reads the `<TitlePage>` of a parsed Final Draft document, or an empty one when it has none. */
export function readTitlePage(root: Element): ImportedTitlePage {
  const titlePage = childNamed(root, "titlepage");
  const content = titlePage && childNamed(titlePage, "content");
  if (!content) return { title: null, lines: [] };
  return splitTitlePage(
    Array.from(content.children)
      .filter((child) => child.localName.toLowerCase() === "paragraph")
      .map(readLine),
  );
}

/** Title page lines as stored in a project's `meta` map, ignoring malformed values. */
export function parseStoredTitlePage(value: string | undefined): TitlePageLine[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((line: unknown) => {
      if (!line || typeof line !== "object") return [];
      const { text, alignment } = line as { text?: unknown; alignment?: unknown };
      if (typeof text !== "string") return [];
      return typeof alignment === "string" ? [{ text, alignment }] : [{ text }];
    });
  } catch {
    return [];
  }
}

/** `lines` in the form a project's `meta` map stores them. */
export const storedTitlePage = (lines: TitlePageLine[]) => JSON.stringify(lines);

/**
 * A Final Draft `<TitlePage>` with `title` centered on top, followed by the rest of the
 * title page kept from an import. An unnamed script's placeholder title is left out, so
 * importing the file names the script after the file instead; with nothing left, there is no
 * title page. `escape` makes text safe for XML.
 */
export function serializeTitlePage(
  title: string,
  lines: TitlePageLine[],
  escape: (value: string) => string,
) {
  const paragraph = ({ text, alignment }: TitlePageLine) =>
    `      <Paragraph${alignment ? ` Alignment="${escape(alignment)}"` : ""} Type="Text"><Text>${escape(text)}</Text></Paragraph>`;
  const heading =
    title.trim() && title.trim() !== untitledScreenplay
      ? [{ text: title, alignment: "Center" }]
      : [];
  if (!heading.length && !lines.length) return "";
  const body = [...heading, ...lines].map(paragraph).join("\n");
  return `  <TitlePage>\n    <Content>\n${body}\n    </Content>\n  </TitlePage>\n`;
}
