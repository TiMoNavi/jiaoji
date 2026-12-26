"use client";

import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Icon } from "./icons";
import {
  ArrowDown01Icon,
  ArrowUpDownIcon,
  GridViewIcon,
  LeftToRightListBulletIcon,
} from "@hugeicons/core-free-icons";
import type { IconSvgElement } from "@hugeicons/react";
import { IconButton as IconButtonItem } from "@/components/aui/icon-button-clean";

/* ---------- Shared parts ---------- */

/** Value that works controlled (value + onChange) or on its own (defaultValue) */
export function useControlled<T>(
  value: T | undefined,
  fallback: T,
  onChange?: (v: T) => void,
): [T, (v: T) => void] {
  const [inner, setInner] = useState(fallback);
  return [value ?? inner, (v: T) => (setInner(v), onChange?.(v))];
}

/**
 * Tabs and radio groups are one stop for Tab: the arrow keys (and Home, End) move between their options and pick
 * the one they land on – focus follows, inside the group's own buttons
 */
export function rove<T extends string>(
  e: ReactKeyboardEvent<HTMLElement>,
  items: readonly T[],
  current: T,
  pick: (item: T) => void,
) {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  const at = items.indexOf(current);
  const next = step
    ? items[(at + step + items.length) % items.length]
    : e.key === "Home"
      ? items[0]
      : e.key === "End"
        ? items[items.length - 1]
        : undefined;
  if (next === undefined) return;
  e.preventDefault();
  pick(next);
  const buttons = [
    ...e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"], [role="radio"]'),
  ];
  buttons[items.indexOf(next)]?.focus();
}

type TabProps = {
  items: string[];
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  /** The id of the panel a tab shows, for aria-controls – leave out when there is none */
  controls?: (item: string) => string | undefined;
};

function useActivePill(current: string, items: string[]) {
  const list = useRef<HTMLDivElement>(null);
  const [pill, setPill] = useState<{ x: number; w: number } | null>(null);

  // The pill follows the active tab; measured from the layout, so it is right at any size
  useLayoutEffect(() => {
    const tab = list.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (tab) setPill({ x: tab.offsetLeft, w: tab.offsetWidth });
  }, [current, items.join("|")]);
  return { list, pill };
}

export function Tabs(props: TabProps) {
  const { items, value, defaultValue, onChange, controls } = props;
  const [current, setCurrent] = useControlled(value, defaultValue ?? items[0], onChange);
  const { list, pill } = useActivePill(current, items);
  return (
    <div
      ref={list}
      className="ui-as-tabs"
      role="tablist"
      onKeyDown={(e) => rove(e, items, current, setCurrent)}
    >
      {pill && (
        <span
          className="ui-as-tabs__pill"
          style={{ transform: `translateX(${pill.x}px)`, width: pill.w }}
          aria-hidden="true"
        />
      )}
      {items.map((item) => (
        <button
          key={item}
          type="button"
          role="tab"
          aria-selected={current === item}
          aria-controls={controls?.(item)}
          tabIndex={current === item || !items.includes(current) ? 0 : -1}
          className="ui-as-tabs__tab"
          onClick={() => setCurrent(item)}
        >
          {item}
        </button>
      ))}
    </div>
  );
}

/** The page's title in the header, with a chevron – a button, so it can open a menu (rename, move, delete…) */
export function BarTitle({ children, onClick }: { children: ReactNode; onClick?: () => void }) {
  return (
    <button
      type="button"
      className="ui-as-bar__pick"
      title={typeof children === "string" ? children : undefined}
      onClick={onClick}
    >
      <span>{children}</span>
      <Icon icon={ArrowDown01Icon} size={13} />
    </button>
  );
}

/** The library's Icon Button, secondary – white with the card's hairline shadow, like the toolbar's other tools */
export function IconButton({
  icon,
  label,
  onClick,
  pressed,
}: {
  icon: IconSvgElement;
  label: string;
  onClick?: () => void;
  pressed?: boolean;
}) {
  return (
    <IconButtonItem
      variant="secondary"
      icon={icon}
      label={label}
      pressed={pressed}
      onClick={onClick}
    />
  );
}

export type SortDir = "asc" | "desc";

/** Flips between A–Z and Z–A; the icon turns with it */
export function SortButton({
  value,
  onChange,
}: {
  value?: SortDir;
  onChange?: (dir: SortDir) => void;
}) {
  const [dir, setDir] = useControlled<SortDir>(value, "asc", onChange);
  return (
    <button
      type="button"
      className="ui-as-tool ui-as-sort"
      data-dir={dir}
      aria-label={dir === "asc" ? "Sorted A to Z – sort Z to A" : "Sorted Z to A – sort A to Z"}
      title={dir === "asc" ? "A–Z" : "Z–A"}
      onClick={() => setDir(dir === "asc" ? "desc" : "asc")}
    >
      <Icon icon={ArrowUpDownIcon} size={15} />
    </button>
  );
}

export type ViewMode = "grid" | "list";

export function ViewToggle({
  value,
  onChange,
}: {
  value?: ViewMode;
  onChange?: (view: ViewMode) => void;
}) {
  const [view, setView] = useControlled<ViewMode>(value, "grid", onChange);
  return (
    <div
      className="ui-as-view"
      role="radiogroup"
      aria-label="View"
      data-view={view}
      onKeyDown={(e) => rove(e, ["grid", "list"] as const, view, setView)}
    >
      <span className="ui-as-view__pill" aria-hidden="true" />
      {(
        [
          ["grid", GridViewIcon, "Grid"],
          ["list", LeftToRightListBulletIcon, "List"],
        ] as const
      ).map(([id, icon, label]) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={view === id}
          tabIndex={view === id ? 0 : -1}
          aria-label={label}
          className="ui-as-view__btn"
          onClick={() => setView(id)}
        >
          <Icon icon={icon} size={15} />
        </button>
      ))}
    </div>
  );
}
