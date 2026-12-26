"use client";

import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { keep, toolsOf } from "./keys";
import { clamp } from "../layout/limits";
import type { IconSvgElement } from "@hugeicons/react";
import { Icon } from "../common/icons";
import type { MenuItem } from "../menus/items";
import { Dropdown } from "../menus/dropdown";
import { ArrowDown01Icon } from "@hugeicons/core-free-icons";

type ToolbarProps = {
  label: string;
  className?: string;
  children: ReactNode;
};

function useToolbarFocus() {
  const bar = useRef<HTMLDivElement>(null);
  const stop = useRef(0);
  const sync = () => {
    const el = bar.current;
    if (!el) return;
    const tools = toolsOf(el);
    stop.current = clamp(stop.current, 0, Math.max(0, tools.length - 1));
    el.querySelectorAll<HTMLElement>("[data-tool]").forEach((t) => (t.tabIndex = -1));
    if (tools[stop.current]) tools[stop.current].tabIndex = 0;
  };
  useLayoutEffect(sync);
  return { bar, stop, sync };
}

function useToolbarTips(bar: RefObject<HTMLDivElement | null>) {
  const tipEl = useRef<HTMLSpanElement>(null);
  const wait = useRef(0);
  const [tip, setTip] = useState<{ text: string; keys?: string; x: number; y: number } | null>(
    null,
  );
  // Exactly one tool takes Tab – the last one you were on
  useEffect(() => () => window.clearTimeout(wait.current), []);
  // The tip stays inside the toolbar's width, so it never widens the panel
  useLayoutEffect(() => {
    const t = tipEl.current;
    const el = bar.current;
    if (!t || !el || !tip) return;
    t.style.left = `${clamp(tip.x - t.offsetWidth / 2, 4, el.clientWidth - t.offsetWidth - 4)}px`;
  }, [tip]);
  const show = (t: HTMLElement) => {
    const el = bar.current;
    if (!el || !t.dataset.tip || t.getAttribute("aria-expanded") === "true") return setTip(null);
    const b = t.getBoundingClientRect();
    const h = el.getBoundingClientRect();
    setTip({
      text: t.dataset.tip,
      keys: t.dataset.keys,
      x: b.left - h.left + b.width / 2,
      y: b.bottom - h.top + 6,
    });
  };
  const hide = () => {
    window.clearTimeout(wait.current);
    setTip(null);
  };
  return { show, hide, tip, tipEl, wait };
}

function toolbarKeys(
  { bar, stop, sync }: ReturnType<typeof useToolbarFocus>,
  hide: () => void,
  e: ReactKeyboardEvent<HTMLDivElement>,
) {
  const t = e.target as HTMLElement;
  if (t.closest(".ui-as-popover")) return;
  if (e.key === "Escape") return hide();
  const tools = toolsOf(bar.current!);
  const at = tools.indexOf(t);
  const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
  const to = step
    ? (at + step + tools.length) % tools.length
    : e.key === "Home"
      ? 0
      : e.key === "End"
        ? tools.length - 1
        : -1;
  if (at < 0 || to < 0) return;
  e.preventDefault();
  stop.current = to;
  sync();
  tools[to].focus();
}

function toolbarHint(
  tip: ReturnType<typeof useToolbarTips>["tip"],
  tipEl: RefObject<HTMLSpanElement | null>,
) {
  if (!tip) return null;
  return (
    <span ref={tipEl} className="ui-asw-tip" aria-hidden="true" style={{ top: tip.y }}>
      {tip.text}
      {tip.keys && <kbd>{tip.keys}</kbd>}
    </span>
  );
}

export function Toolbar({ label, className, children }: ToolbarProps) {
  const focus = useToolbarFocus();
  const { bar, stop, sync } = focus;
  const { show, hide, tip, tipEl, wait } = useToolbarTips(bar);
  return (
    <div
      ref={bar}
      role="toolbar"
      aria-label={label}
      className={["ui-asw-tb", className].filter(Boolean).join(" ")}
      onKeyDown={(e) => toolbarKeys(focus, hide, e)}
      onFocus={(e) => {
        const t = e.target as HTMLElement;
        const at = toolsOf(bar.current!).indexOf(t);
        if (at >= 0) {
          stop.current = at;
          sync();
        }
        if (at >= 0 && t.matches(":focus-visible")) show(t);
        else hide();
      }}
      onBlur={hide}
      onPointerOver={(e) => {
        const t = (e.target as HTMLElement).closest<HTMLElement>("[data-tip]");
        if (!t || t.closest(".ui-as-popover")) return;
        window.clearTimeout(wait.current);
        wait.current = window.setTimeout(() => show(t), tip ? 0 : 480);
      }}
      onPointerLeave={hide}
      onPointerDown={hide}
    >
      {children}
      {toolbarHint(tip, tipEl)}
    </div>
  );
}

/** A 28px icon button of a toolbar – its name in a tip, with the shortcut */
export function Tool({
  icon,
  label,
  keys,
  pressed,
  disabled,
  onClick,
}: {
  icon: IconSvgElement;
  label: string;
  keys?: string;
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="ui-asw-tool"
      data-tool
      data-tip={label}
      data-keys={keys}
      aria-label={label}
      aria-pressed={pressed}
      aria-disabled={disabled || undefined}
      onMouseDown={keep}
      onClick={() => !disabled && onClick()}
    >
      <Icon icon={icon} size={16} />
    </button>
  );
}

/** A tool that opens a menu – with what's chosen as text when there's room */
export function MenuTool({
  icon,
  label,
  text,
  items,
  align = "start",
}: {
  icon: IconSvgElement;
  label: string;
  text?: string;
  items: MenuItem[];
  align?: "start" | "end";
}) {
  return (
    <Dropdown
      align={align}
      items={items}
      className="ui-asw-tool-anchor"
      trigger={({ open, toggle }) => (
        <button
          type="button"
          className="ui-asw-tool ui-asw-tool--menu"
          data-tool
          data-tip={label}
          aria-label={text ? `${label}: ${text}` : label}
          aria-haspopup="menu"
          aria-expanded={open}
          onMouseDown={keep}
          onClick={toggle}
        >
          <Icon icon={icon} size={16} />
          {text && <span className="ui-asw-tool__text">{text}</span>}
          <Icon icon={ArrowDown01Icon} size={12} />
        </button>
      )}
    />
  );
}
