/** Locating DOM selection edges as text offsets within paragraph elements. */

const elementOf = (node: Node | null | undefined) =>
  node?.nodeType === Node.ELEMENT_NODE ? (node as Element) : node?.parentElement;

export const closestFromNode = (node: Node | null | undefined, selector: string) =>
  elementOf(node)?.closest<HTMLElement>(selector);

/** Number of characters of `root`'s text that come before `offset` within `node`. */
export const textOffsetIn = (root: Node, node: Node, offset: number) => {
  const before = document.createRange();
  before.selectNodeContents(root);
  before.setEnd(node, offset);
  return before.toString().length;
};

type SelectionEdge = {
  /** The paragraph element the edge falls in, or the first or last one the range covers. */
  root: HTMLElement;
  /** The edge's text offset within `root`. */
  offset: number;
  /** Whether the edge itself lies inside `root`, rather than on a wrapper around it. */
  inside: boolean;
};

const textLengthOf = (root: HTMLElement) => textOffsetIn(root, root, root.childNodes.length);

// Where one edge of `range` falls among the paragraphs matching `selector`. Select All leaves
// an edge on a paragraph's wrapper or the editable root rather than in its text, so such an
// edge resolves to the first (start) or last (end) paragraph the range covers.
const selectionEdge = (
  range: Range,
  selector: string,
  edge: "start" | "end",
): SelectionEdge | null => {
  const container = edge === "start" ? range.startContainer : range.endContainer;
  const offset = edge === "start" ? range.startOffset : range.endOffset;
  const inside = closestFromNode(container, selector);
  if (inside)
    return { root: inside, offset: textOffsetIn(inside, container, offset), inside: true };
  const covered = [...document.querySelectorAll<HTMLElement>(selector)].filter((root) =>
    range.intersectsNode(root),
  );
  const root = edge === "start" ? covered[0] : covered.at(-1);
  if (!root) return null;
  return { root, offset: edge === "start" ? 0 : textLengthOf(root), inside: false };
};

export const selectionEdges = (range: Range, selector: string) => {
  const start = selectionEdge(range, selector, "start");
  const end = selectionEdge(range, selector, "end");
  return start && end ? { start, end } : null;
};

export const selectedRoots = (range: Range, selector: string) => {
  const edges = selectionEdges(range, selector);
  if (!edges) return null;
  const roots = [...document.querySelectorAll<HTMLElement>(selector)];
  const startIndex = roots.indexOf(edges.start.root);
  const endIndex = roots.indexOf(edges.end.root);
  if (startIndex < 0 || endIndex < startIndex) return null;
  return { ...edges, roots: roots.slice(startIndex, endIndex + 1) };
};
