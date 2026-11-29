export type DiffSegment = { type: "same" | "removed" | "added"; text: string };

const commonPrefixLength = (left: string, right: string) => {
  let length = 0;
  while (length < left.length && length < right.length && left[length] === right[length]) length++;
  return length;
};

const commonSuffixLength = (left: string, right: string, floor: number) => {
  let length = 0;
  while (
    left.length - length > floor &&
    right.length - length > floor &&
    left[left.length - length - 1] === right[right.length - length - 1]
  )
    length++;
  return length;
};

/** The single changed span between the live text and a saved version's text. */
export const diffSegments = (live: string, historic: string): DiffSegment[] => {
  const start = commonPrefixLength(live, historic);
  const suffix = commonSuffixLength(live, historic, start);
  const liveEnd = live.length - suffix;
  const historicEnd = historic.length - suffix;
  const segments: DiffSegment[] = [
    { type: "same", text: live.slice(0, start) },
    { type: "removed", text: live.slice(start, liveEnd) },
    { type: "added", text: historic.slice(start, historicEnd) },
    { type: "same", text: live.slice(liveEnd) },
  ];
  return segments.filter((segment) => segment.text);
};
