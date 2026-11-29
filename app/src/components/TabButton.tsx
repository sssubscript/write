import type { ElementType } from "react";

/** A tab in one of the side panels' tab lists, with an item count after its label. */
export function TabButton<Tab extends string>({
  tab,
  activeTab,
  onSelect,
  label,
  count,
  countElement: Count = "span",
}: {
  tab: Tab;
  activeTab: Tab;
  onSelect: (tab: Tab) => void;
  label: string;
  count: number;
  countElement?: ElementType;
}) {
  return (
    <button
      className={activeTab === tab ? "is-active" : ""}
      type="button"
      role="tab"
      aria-selected={activeTab === tab}
      onClick={() => onSelect(tab)}
    >
      {label} <Count>{count}</Count>
    </button>
  );
}
