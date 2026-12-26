"use client";

import type { IconSvgElement } from "@hugeicons/react";
import { Fragment, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { Icon } from "../common/icons";
import { ArrowRight01Icon, Tick02Icon } from "@hugeicons/core-free-icons";

export type MenuItem = {
  label: string;
  /** Second line in a lighter color */
  description?: string;
  icon?: IconSvgElement;
  /** A brand mark (Gmail, Slack …) in place of the icon, at 16px */
  logo?: ReactNode;
  /** Shows a check – for choices like a model or a period */
  checked?: boolean;
  /** Red text, e.g. Delete */
  danger?: boolean;
  /** A keyboard shortcut on the right, e.g. "⌥⌘R" */
  shortcut?: string;
  /** A line above this item, to group the ones after it */
  divider?: boolean;
  /** More choices that open to the side on hover or focus */
  submenu?: MenuItem[];
  onSelect?: () => void;
};

/** The items of one menu level – not the ones in its submenus */
const menuItems = (menu: Element | null) =>
  menu
    ? [
        ...menu.querySelectorAll<HTMLElement>(
          ':scope > [role^="menuitem"], :scope > .ui-as-menu__sub > [role^="menuitem"]',
        ),
      ]
    : [];

/** Focuses a menu's checked item, or its first one */
export function focusMenu(menu: HTMLElement | null) {
  const items = menuItems(menu);
  (items.find((i) => i.getAttribute("aria-checked") === "true") ?? items[0])?.focus({
    preventScroll: true,
  });
}

/**
 * Arrow keys move through a menu's items (wrapping), Home and End jump to the ends; on an item with a submenu
 * Arrow Right, Enter or Space step into it, Arrow Left steps back out
 */
function onMenuKey(e: ReactKeyboardEvent<HTMLDivElement>) {
  const menu = e.currentTarget;
  const items = menuItems(menu);
  const at = items.indexOf(document.activeElement as HTMLElement);
  const sub = (document.activeElement as HTMLElement | null)?.closest(".ui-as-menu__sub");
  const go = (i: number) => {
    e.preventDefault();
    e.stopPropagation();
    items[(i + items.length) % items.length]?.focus();
  };
  if (e.key === "ArrowDown") go(at + 1);
  else if (e.key === "ArrowUp") go(at < 0 ? -1 : at - 1);
  else if (e.key === "Home") go(0);
  else if (e.key === "End") go(-1);
  else if (at >= 0 && sub?.parentElement === menu && ["ArrowRight", "Enter", " "].includes(e.key)) {
    e.preventDefault();
    e.stopPropagation();
    focusMenu(sub.querySelector<HTMLElement>('[role="menu"]'));
  } else if (
    e.key === "ArrowLeft" &&
    menu.parentElement?.classList.contains("ui-as-menu__subpanel")
  ) {
    e.preventDefault();
    e.stopPropagation();
    menu
      .closest(".ui-as-menu__sub")
      ?.querySelector<HTMLElement>(':scope > [role^="menuitem"]')
      ?.focus();
  }
}

function renderMenuFace(item: MenuItem) {
  return (
    <>
      {item.logo ? (
        <span className="ui-as-menu__logo" aria-hidden="true">
          {item.logo}
        </span>
      ) : (
        item.icon && <Icon icon={item.icon} size={15} />
      )}
      <span className="ui-as-menu__label" title={item.label}>
        <span className="ui-as-menu__text">{item.label}</span>
        {item.description && <small>{item.description}</small>}
      </span>
      {item.shortcut && <kbd className="ui-as-menu__kbd">{item.shortcut}</kbd>}
      {item.submenu && <Icon icon={ArrowRight01Icon} size={14} />}
      {item.checked && <Icon icon={Tick02Icon} size={14} />}
    </>
  );
}

function renderSubmenu(item: MenuItem, onPick: () => void) {
  if (!item.submenu) return null;
  const face = renderMenuFace(item);
  return (
    <span className="ui-as-menu__sub">
      <button
        type="button"
        role="menuitem"
        aria-haspopup="menu"
        tabIndex={-1}
        className="ui-as-menu__item"
        // A click (or tap – no hover on touch) opens it too and keeps it open
        onClick={(e) => {
          const sub = e.currentTarget.parentElement;
          sub?.parentElement
            ?.querySelectorAll(":scope > .ui-as-menu__sub[data-open]")
            .forEach((other) => other !== sub && other.removeAttribute("data-open"));
          sub?.toggleAttribute("data-open");
        }}
      >
        {face}
      </button>
      <span className="ui-as-menu ui-as-menu__subpanel">
        <MenuList items={item.submenu} onPick={onPick} />
      </span>
    </span>
  );
}

function renderMenuSelection(item: MenuItem, onPick: () => void) {
  const face = renderMenuFace(item);
  return (
    <button
      type="button"
      role={item.checked === undefined ? "menuitem" : "menuitemradio"}
      aria-checked={item.checked}
      tabIndex={-1}
      className="ui-as-menu__item"
      data-danger={item.danger || undefined}
      data-rich={item.description ? true : undefined}
      onClick={() => {
        item.onSelect?.();
        onPick();
      }}
    >
      {face}
    </button>
  );
}

export function MenuList({ items, onPick }: { items: MenuItem[]; onPick: () => void }) {
  return (
    <div role="menu" className="ui-as-menu__list" onKeyDown={onMenuKey}>
      {items.length === 0 && <span className="ui-as-menu__empty">Nothing here yet</span>}
      {items.map((item, i) => {
        return (
          <Fragment key={`${i}-${item.label}`}>
            {item.divider && <span className="ui-as-menu__sep" role="separator" />}
            {item.submenu ? renderSubmenu(item, onPick) : renderMenuSelection(item, onPick)}
          </Fragment>
        );
      })}
    </div>
  );
}
