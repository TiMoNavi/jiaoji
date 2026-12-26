"use client";

import type { IconSvgElement } from "@hugeicons/react";
import {
  Fragment,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Icon } from "../common/icons";
import { ArrowRight01Icon, Tick02Icon } from "@hugeicons/core-free-icons";

/* ---------- Context menus: right-click anywhere in an artifact – the shell's menu look, at the pointer ---------- */

/** One line of a context menu – every one with an icon; the shortcut shows on the right */
export type CtxItem = {
  label: string;
  icon: IconSvgElement;
  keys?: string;
  disabled?: boolean;
  danger?: boolean;
  /** A line above it */
  divider?: boolean;
  /** A choice – shows a check when true */
  checked?: boolean;
  submenu?: CtxItem[];
  onSelect?: () => void;
};

type CtxAt<K extends string> = { x: number; y: number; kind: K; back: HTMLElement | null };

/** Shift F10 and the context menu key open it from the keyboard */
export const isMenuKey = (e: { key: string; shiftKey: boolean }) =>
  e.key === "ContextMenu" || (e.shiftKey && e.key === "F10");

/**
 * A context menu for one viewer: open it at the pointer (or on an element, from the keyboard) with a kind, and render
 * it with items made from the viewer's state right now – so every action works on what's selected at that moment
 */
export function useContextMenu<K extends string>() {
  const [at, setAt] = useState<CtxAt<K> | null>(null);
  const open = (x: number, y: number, kind: K, back?: HTMLElement | null) =>
    setAt({ x, y, kind, back: back ?? (document.activeElement as HTMLElement | null) });
  const openOn = (el: Element | null | undefined, kind: K, back?: HTMLElement | null) => {
    const r = el?.getBoundingClientRect();
    if (r) open(r.left + Math.min(12, r.width / 2), r.top + Math.min(r.height, 26), kind, back);
  };
  const render = (build: (kind: K) => { label: string; items: CtxItem[] }) => {
    if (!at) return null;
    const { label, items } = build(at.kind);
    return (
      <ContextMenu
        key={`${at.x}:${at.y}:${at.kind}`}
        x={at.x}
        y={at.y}
        label={label}
        items={items}
        back={at.back}
        onClose={(refocus) => {
          setAt(null);
          if (refocus && at.back?.isConnected) at.back.focus({ preventScroll: true });
        }}
      />
    );
  };
  return { open, openOn, render, isOpen: !!at };
}

type ContextMenuProps = {
  x: number;
  y: number;
  label: string;
  items: CtxItem[];
  back: HTMLElement | null;
  onClose: (refocus: boolean) => void;
};

function usePopupPlacement(x: number, y: number) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    // A transformed ancestor moves "fixed" – measure where it landed and correct by that
    const r = el.getBoundingClientRect();
    const ox = r.left - x;
    const oy = r.top - y;
    const left = x + r.width > window.innerWidth - 6 ? Math.max(6, x - r.width) : x;
    const top = y + r.height > window.innerHeight - 6 ? Math.max(6, y - r.height) : y;
    el.style.left = `${left - ox}px`;
    el.style.top = `${top - oy}px`;
  }, [x, y]);
  return ref;
}

function useDismissPopup(
  ref: RefObject<HTMLDivElement | null>,
  onClose: ContextMenuProps["onClose"],
) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const inside = (t: EventTarget | null) => !!t && !!ref.current?.contains(t as Node);
    const down = (e: PointerEvent) => !inside(e.target) && close.current(false);
    const scroll = (e: Event) => !inside(e.target) && close.current(false);
    const away = () => close.current(false);
    document.addEventListener("pointerdown", down, true);
    window.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", away);
    window.addEventListener("blur", away);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      window.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", away);
      window.removeEventListener("blur", away);
    };
  }, []);
  return close;
}

function ContextMenu({ x, y, items, label, back, onClose }: ContextMenuProps) {
  const ref = usePopupPlacement(x, y);
  const close = useDismissPopup(ref, onClose);
  const host = back?.closest<HTMLElement>(".ui-as") ?? document.body;
  return createPortal(
    // Portaled, but React still bubbles its events up the component tree – they stop here
    <div
      ref={ref}
      className="ui-as-menu ui-asw-ctx"
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <CtxPanel
        items={items}
        label={label}
        close={(refocus) => close.current(refocus)}
        focusFirst
      />
    </div>,
    host,
  );
}

type MenuPanelProps = {
  items: CtxItem[];
  label: string;
  close: (refocus: boolean) => void;
  onBack?: () => void;
  focusFirst?: boolean;
};

function usePanelMenu({ items, close, focusFirst }: MenuPanelProps) {
  const list = useRef<HTMLDivElement>(null);
  const [sub, setSub] = useState<{ at: number; key: boolean } | null>(null);
  const wait = useRef(0);
  const rows = () => [
    ...(list.current?.querySelectorAll<HTMLElement>(
      ":scope > .ui-asw-ctx__row > [role^='menuitem']",
    ) ?? []),
  ];
  useLayoutEffect(() => {
    // A submenu that would leave the screen opens to the other side, and moves up when it's too low
    const panel = list.current?.parentElement;
    if (panel?.classList.contains("ui-asw-ctx__sub")) {
      const r = panel.getBoundingClientRect();
      if (r.right > window.innerWidth - 6) panel.dataset.flip = "";
      if (r.bottom > window.innerHeight - 6)
        panel.style.top = `${window.innerHeight - 6 - r.bottom - 4}px`;
    }
    if (focusFirst)
      (rows().find((b) => !b.hasAttribute("aria-disabled")) ?? rows()[0])?.focus({
        preventScroll: true,
      });
    return () => window.clearTimeout(wait.current);
  }, []);
  const pick = (i: number, key: boolean) => {
    const it = items[i];
    if (!it || it.disabled) return;
    if (it.submenu) return setSub({ at: i, key });
    close(true);
    it.onSelect?.();
  };
  return { list, sub, setSub, rows, wait, pick };
}

type PanelMenu = ReturnType<typeof usePanelMenu>;

function handlePanelKey(
  { items, onBack, close }: MenuPanelProps,
  { rows, setSub, pick }: PanelMenu,
  e: ReactKeyboardEvent<HTMLDivElement>,
) {
  e.stopPropagation();
  const bs = rows();
  const at = bs.indexOf(document.activeElement as HTMLElement);
  const go = (i: number) => {
    e.preventDefault();
    setSub(null);
    bs[(i + bs.length) % bs.length]?.focus({ preventScroll: true });
  };
  if (e.key === "ArrowDown") go(at + 1);
  else if (e.key === "ArrowUp") go(at < 0 ? -1 : at - 1);
  else if (e.key === "Home") go(0);
  else if (e.key === "End") go(-1);
  else if (
    (e.key === "ArrowRight" && items[at]?.submenu) ||
    ((e.key === "Enter" || e.key === " ") && at >= 0)
  ) {
    e.preventDefault();
    pick(at, true);
  } else if (e.key === "ArrowLeft" && onBack) {
    e.preventDefault();
    onBack();
  } else if (e.key === "Escape") {
    e.preventDefault();
    if (onBack) onBack();
    else close(true);
  } else if (e.key === "Tab") {
    e.preventDefault();
    close(true);
  }
}

function renderPanelButton(state: PanelMenu, it: CtxItem, i: number) {
  const { sub, wait, setSub, pick } = state;
  return (
    <button
      type="button"
      role={it.checked === undefined ? "menuitem" : "menuitemcheckbox"}
      aria-checked={it.checked}
      aria-disabled={it.disabled || undefined}
      aria-haspopup={it.submenu ? "menu" : undefined}
      aria-expanded={it.submenu ? sub?.at === i : undefined}
      tabIndex={-1}
      className="ui-as-menu__item"
      data-danger={it.danger || undefined}
      data-open={(it.submenu && sub?.at === i) || undefined}
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") e.currentTarget.focus({ preventScroll: true });
        window.clearTimeout(wait.current);
        wait.current = window.setTimeout(
          () => setSub(it.submenu && !it.disabled ? { at: i, key: false } : null),
          it.submenu ? 90 : 180,
        );
      }}
      onClick={() => pick(i, false)}
    >
      <Icon icon={it.icon} size={15} />
      <span className="ui-as-menu__label">
        <span className="ui-as-menu__text">{it.label}</span>
      </span>
      {it.keys && <kbd className="ui-as-menu__kbd">{it.keys}</kbd>}
      {it.checked && <Icon icon={Tick02Icon} size={14} />}
      {it.submenu && <Icon icon={ArrowRight01Icon} size={14} />}
    </button>
  );
}

function renderPanelRow(state: PanelMenu, it: CtxItem, i: number, close: MenuPanelProps["close"]) {
  const { sub, setSub, rows } = state;
  return (
    <Fragment key={`${i}-${it.label}`}>
      {it.divider && i > 0 && <span className="ui-as-menu__sep" role="separator" />}
      <span className="ui-asw-ctx__row">
        {renderPanelButton(state, it, i)}
        {it.submenu && sub?.at === i && (
          <span className="ui-as-menu ui-asw-ctx__sub">
            <CtxPanel
              items={it.submenu}
              label={it.label}
              close={close}
              focusFirst={sub.key}
              onBack={() => {
                setSub(null);
                rows()[i]?.focus({ preventScroll: true });
              }}
            />
          </span>
        )}
      </span>
    </Fragment>
  );
}

function CtxPanel(props: MenuPanelProps) {
  const { label, items, close } = props;
  const state = usePanelMenu(props);
  const { list } = state;
  return (
    <div
      ref={list}
      role="menu"
      aria-label={label}
      className="ui-as-menu__list"
      onKeyDown={(e) => handlePanelKey(props, state, e)}
    >
      {items.map((item, index) => renderPanelRow(state, item, index, close))}
    </div>
  );
}
