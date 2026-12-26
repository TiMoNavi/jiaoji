"use client";

import type { useDrawer, useSidebarNavigation } from "./use-drawer";
import { useEffect, useRef } from "react";
import { firstFocusable } from "../menus/focus";
import type { useGuide } from "../navigation/use-guide";
import type { useShellPanel } from "../canvas/use-shell-panel";

export function useOverlayFocus(
  sidebar: ReturnType<typeof useSidebarNavigation>,
  drawerState: ReturnType<typeof useDrawer>,
) {
  const { overlay } = sidebar;
  const { root } = drawerState;
  const lastOverlay = useRef<typeof overlay>(null);
  useEffect(() => {
    const el = root.current;
    const was = lastOverlay.current;
    lastOverlay.current = overlay;
    if (!el || was === overlay) return;
    if (overlay) {
      const box = el.querySelector<HTMLElement>(
        overlay === "side" ? ":scope > .ui-as-side" : ":scope > .ui-as-panel",
      );
      if (box) firstFocusable(box)?.focus({ preventScroll: true });
    } else if (was) {
      const box = el.querySelector(
        was === "side" ? ":scope > .ui-as-side" : ":scope > .ui-as-panel",
      );
      const at = document.activeElement;
      if (!at || at === document.body || box?.contains(at))
        el.querySelector<HTMLElement>(
          was === "side" ? ":scope > .ui-as-side-open" : ":scope > .ui-as-panel-open",
        )?.focus({ preventScroll: true });
    }
  }, [overlay]);
}

export function useShellEscape(
  guideState: ReturnType<typeof useGuide>,
  drawerState: ReturnType<typeof useDrawer>,
  canvas: ReturnType<typeof useShellPanel>,
) {
  const { guideOpen, setGuideOpen, guide } = guideState;
  const { drawer, setDrawer, narrow } = drawerState;
  const { paneOpen, setPaneOpen } = canvas;
  useEffect(() => {
    if (!guideOpen) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && setGuideOpen(false);
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [guideOpen]);
  // Escape closes the drawer – unless the setup guide is open, then it closes the guide first
  useEffect(() => {
    if (!drawer || guide !== "closed") return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && setDrawer(false);
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [drawer, guide]);
  // Narrow: Escape closes the work area that slid in from the right
  useEffect(() => {
    if (!narrow || !paneOpen) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && setPaneOpen(false);
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [narrow, paneOpen]);
}
