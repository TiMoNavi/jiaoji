"use client";

import type { FolderProps } from "./state";
import type { useFolderPath, visibleEntries } from "./location";
import type { MenuItem } from "../menus/items";
import { SORTS, type SortKey } from "./entries";
import {
  ArrowDown01Icon,
  ArrowUp01Icon,
  SortByDown01Icon,
  SortByUp01Icon,
} from "@hugeicons/core-free-icons";
import { Icon } from "../common/icons";

export function sortActions(options: FolderProps, pathState: ReturnType<typeof useFolderPath>) {
  const { width } = options;
  const { sort, setSort } = pathState;
  const showDate = width >= 260;
  const shortDate = width < 420;
  const sortItems: MenuItem[] = [
    ...SORTS.map((s) => ({
      label: s.label,
      icon: s.icon,
      checked: sort.key === s.key,
      onSelect: () => setSort((x) => ({ ...x, key: s.key })),
    })),
    {
      label: "Ascending",
      icon: SortByUp01Icon,
      checked: sort.dir === 1,
      divider: true,
      onSelect: () => setSort((x) => ({ ...x, dir: 1 })),
    },
    {
      label: "Descending",
      icon: SortByDown01Icon,
      checked: sort.dir === -1,
      onSelect: () => setSort((x) => ({ ...x, dir: -1 })),
    },
  ];
  return { showDate, shortDate, sortItems };
}

export function columnHeadings(
  pathState: ReturnType<typeof useFolderPath>,
  options: FolderProps,
  visible: ReturnType<typeof visibleEntries>,
) {
  const { sort, setSort, path } = pathState;
  const { name } = options;
  const { items } = visible;
  const head = (key: SortKey, label: string) => (
    <button
      type="button"
      className="ui-asw-fd__sort"
      data-on={sort.key === key || undefined}
      aria-label={`${label}${sort.key === key ? `, sorted ${sort.dir === 1 ? "ascending" : "descending"}` : ""} – sort by ${label.toLowerCase()}`}
      onClick={() =>
        setSort((x) => (x.key === key ? { key, dir: x.dir === 1 ? -1 : 1 } : { key, dir: 1 }))
      }
    >
      {label}
      {sort.key === key && (
        <Icon icon={sort.dir === 1 ? ArrowUp01Icon : ArrowDown01Icon} size={12} />
      )}
    </button>
  );
  const crumbs = [name, ...path];
  const count = items.length;
  return { head, crumbs, count };
}
