"use client";

import { type ReactNode, useState } from "react";
import type { MenuItem } from "./items";
import { DropdownMenu, type DropdownMenuItem } from "@/components/aui/dropdown-menu-clean";
import { FilterMenu, type FilterGroup, type FilterValue } from "@/components/aui/filter-menu-clean";
import { Icon } from "../common/icons";
import { ArrowDown01Icon, FilterIcon } from "@hugeicons/core-free-icons";
import { Popover } from "../common/search";
import type { IconSvgElement } from "@hugeicons/react";

/** Any trigger with a menu – the library's Dropdown Menu; the trigger gets the open state and a toggle */
export function Dropdown({
  trigger,
  items,
  align = "start",
  side = "bottom",
  title,
  header,
  className,
}: {
  trigger: (props: { open: boolean; toggle: () => void }) => ReactNode;
  items: MenuItem[];
  align?: "start" | "end";
  side?: "bottom" | "top";
  /** Small heading above the items */
  title?: string;
  /** Anything above the items, e.g. who is signed in */
  header?: ReactNode;
  className?: string;
}) {
  return (
    <DropdownMenu
      trigger={({ open, toggle }) => trigger({ open, toggle: () => toggle() })}
      items={items as unknown as DropdownMenuItem[]}
      align={align}
      side={side}
      title={title}
      header={header}
      className={["ui-as-anchor", className].filter(Boolean).join(" ")}
      menuClassName="ui-as-popover ui-as-menu"
    />
  );
}

type FilterProps = {
  label: string;
  groups: FilterGroup[];
  value: FilterValue;
  onChange: (value: FilterValue) => void;
  align?: "start" | "end";
};

function renderFilterTrigger(label: string, count: number, open: boolean, toggle: () => void) {
  return (
    <button
      type="button"
      className="ui-as-tool ui-as-tool--label"
      aria-expanded={open}
      data-active={count > 0 || undefined}
      onClick={toggle}
    >
      <Icon icon={FilterIcon} size={15} />
      {label}
      {count > 0 ? (
        <span className="ui-as-tool__count">{count}</span>
      ) : (
        <Icon icon={ArrowDown01Icon} size={13} />
      )}
    </button>
  );
}

export function FilterButton({ label, groups, value, onChange, align = "end" }: FilterProps) {
  const [open, setOpen] = useState(false);
  const count = Object.values(value).reduce((n, ids) => n + ids.length, 0);
  return (
    <span className="ui-as-anchor">
      {renderFilterTrigger(label, count, open, () => setOpen((current) => !current))}
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        align={align}
        className="ui-as-popover--filter"
      >
        <FilterMenu
          groups={groups}
          value={value}
          onChange={onChange}
          defaultOpen={groups.map((g) => g.id)}
          hints={false}
          title={label}
        />
      </Popover>
    </span>
  );
}

type ChoiceMenuProps<T extends string> = {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  icon?: IconSvgElement;
  align?: "start" | "end";
  className?: string;
};

export function MenuButton<T extends string>(props: ChoiceMenuProps<T>) {
  const { value, options, onChange, icon, align = "end", className } = props;
  const current = options.find((o) => o.value === value);
  return (
    <DropdownMenu
      align={align}
      className="ui-as-anchor"
      menuClassName="ui-as-popover ui-as-menu"
      items={options.map((o) => ({
        label: o.label,
        checked: o.value === value,
        onSelect: () => onChange(o.value),
      }))}
      trigger={({ open, toggle, triggerProps }) => (
        <button
          {...triggerProps}
          type="button"
          className={["ui-as-tool ui-as-tool--label", className].filter(Boolean).join(" ")}
          aria-expanded={open}
          onClick={() => toggle()}
        >
          {icon && <Icon icon={icon} size={15} />}
          {current?.label}
          <Icon icon={ArrowDown01Icon} size={13} />
        </button>
      )}
    />
  );
}
