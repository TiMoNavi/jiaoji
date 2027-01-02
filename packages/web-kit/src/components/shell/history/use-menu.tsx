"use client";

import type { historyDefaults } from "./state";
import type { useChats, useHistoryNotices } from "./use-history";
import { useEffect, useLayoutEffect } from "react";
import { focusMenu } from "../menus/items";

export function useHistoryMenu(
  options: ReturnType<typeof historyDefaults>,
  items: ReturnType<typeof useChats>,
) {
  const { side } = options;
  const { setMenu } = items;
  // The menu opens under its ⋯ button – drawn in the sidebar, so the scrolling list doesn't cut it off – or above it near the bottom
  const openMenu = (id: string, button: HTMLElement) => {
    const box = side.current?.getBoundingClientRect();
    if (!box || !side.current) return;
    const r = button.getBoundingClientRect();
    const scale = box.width / side.current.offsetWidth || 1;
    setMenu((m) =>
      m?.id === id
        ? null
        : {
            id,
            left: (r.left - box.left) / scale,
            below: (r.bottom - box.top) / scale + 4,
            above: (r.top - box.top) / scale - 4,
          },
    );
  };
  // The menu's ⋯ button – the focus returns to it when the menu closes from the keyboard
  const menuButton = (id: string) =>
    side.current?.querySelector<HTMLElement>(`[data-chat-menu="${CSS.escape(id)}"]`);
  return { openMenu, menuButton };
}

export function useAlignHistoryMenu(
  notices: ReturnType<typeof useHistoryNotices>,
  items: ReturnType<typeof useChats>,
  options: ReturnType<typeof historyDefaults>,
) {
  const { panel } = notices;
  const { menu } = items;
  const { side } = options;
  useLayoutEffect(() => {
    const el = panel.current;
    if (!menu || !el || !side.current) return;
    const room = side.current.offsetHeight - 8;
    el.style.top = `${menu.below + el.offsetHeight > room ? Math.max(8, menu.above - el.offsetHeight) : menu.below}px`;
    // Never past the sidebar's right edge – on a phone the drawer is narrower than the menu's usual reach
    el.style.left = `${Math.max(8, Math.min(menu.left, side.current.offsetWidth - el.offsetWidth - 8))}px`;
  }, [menu, side]);
  const menuId = menu?.id;
  useEffect(() => {
    if (menuId) focusMenu(panel.current?.querySelector<HTMLElement>('[role="menu"]') ?? null);
  }, [menuId]);
}

export function useCloseHistoryMenu(
  items: ReturnType<typeof useChats>,
  notices: ReturnType<typeof useHistoryNotices>,
  location: ReturnType<typeof useHistoryMenu>,
  options: ReturnType<typeof historyDefaults>,
) {
  const { menu, setMenu } = items;
  const { panel } = notices;
  const { menuButton } = location;
  const { side } = options;
  useEffect(() => {
    if (!menu) return;
    const away = (e: PointerEvent) => {
      const t = e.target as Element;
      if (!panel.current?.contains(t) && !t.closest?.(`[data-chat-menu="${CSS.escape(menu.id)}"]`))
        setMenu(null);
    };
    // First in line, so the drawer around it stays open
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      if (panel.current?.contains(document.activeElement))
        menuButton(menu.id)?.focus({ preventScroll: true });
      setMenu(null);
    };
    const scroll = () => setMenu(null);
    const nav = side.current?.querySelector(".ui-as-side__nav");
    document.addEventListener("pointerdown", away);
    window.addEventListener("keydown", key, true);
    nav?.addEventListener("scroll", scroll);
    return () => {
      document.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", key, true);
      nav?.removeEventListener("scroll", scroll);
    };
  }, [menu, side]);
}
