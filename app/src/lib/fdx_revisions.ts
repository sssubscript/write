import type { DeletedRun, RevisionRun, RevisionSets } from "./fdx_types";
import { childrenNamed, escapeXml, isNamed } from "./fdx_xml";

// Adjacent runs of the same revision set, such as a bold word inside revised text, merge into one.
function revisionRuns(runs: { text: string; revision: string }[]) {
  const revisions: RevisionRun[] = [];
  let offset = 0;
  for (const { text, revision } of runs) {
    const start = offset;
    offset += text.length;
    if (!revision || !text) continue;
    const last = revisions.at(-1);
    if (last && last.end === start && last.revision === revision) last.end = offset;
    else revisions.push({ start, end: offset, revision });
  }
  return revisions;
}

// The revised runs of a paragraph's <Text> children, by their RevisionID.
export function paragraphRevisions(element: Element): RevisionRun[] {
  return revisionRuns(
    childrenNamed(element, "text").map((child) => ({
      text: child.textContent || "",
      revision: child.getAttribute("RevisionID")?.trim() || "",
    })),
  );
}

// A paragraph's <DeletedText> runs, each at the offset of the <Text> that follows it.
export function paragraphDeletions(element: Element): DeletedRun[] {
  const deletions: DeletedRun[] = [];
  let offset = 0;
  for (const child of Array.from(element.children)) {
    const text = child.textContent || "";
    if (isNamed(child, "text")) offset += text.length;
    else if (isNamed(child, "deletedtext") && text)
      deletions.push({
        at: offset,
        text,
        revision: child.getAttribute("RevisionID")?.trim() || "",
      });
  }
  return deletions;
}

export function parseRevisionSets(element: Element | undefined): RevisionSets | null {
  if (!element) return null;
  const sets = childrenNamed(element, "revision")
    .map((revision) => ({
      id: revision.getAttribute("ID")?.trim() || "",
      name: revision.getAttribute("Name") || "",
      mark: revision.getAttribute("Mark") || "",
      color: revision.getAttribute("Color") || "",
      style: revision.getAttribute("Style") || "",
    }))
    .filter((set) => set.id);
  const activeSet = element.getAttribute("ActiveSet")?.trim() || null;
  return sets.length || activeSet ? { activeSet, sets } : null;
}

export function serializeRevisionSets(revisions: RevisionSets | null | undefined) {
  if (!revisions || (!revisions.sets.length && !revisions.activeSet)) return "";
  const active = revisions.activeSet ? ` ActiveSet="${escapeXml(revisions.activeSet)}"` : "";
  const sets = revisions.sets
    .map(
      (set) =>
        `    <Revision Color="${escapeXml(set.color)}" ID="${escapeXml(set.id)}" Mark="${escapeXml(set.mark)}" Name="${escapeXml(set.name)}" Style="${escapeXml(set.style)}"/>\n`,
    )
    .join("");
  return `  <Revisions${active}>\n${sets}  </Revisions>\n`;
}

export const deletedText = ({ text, revision }: DeletedRun) =>
  `<DeletedText${revision ? ` RevisionID="${escapeXml(revision)}"` : ""}>${escapeXml(text)}</DeletedText>`;
