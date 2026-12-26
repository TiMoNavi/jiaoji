"use client";

import { useLayoutEffect, useRef, useState } from "react";
import type { useColumnSizes } from "./use-widths";
import type { useShellPanel } from "../canvas/use-shell-panel";
import type { shellOptions } from "../state";
import { NARROW } from "./limits";

export function useDrawer() {
  // While an edge is dragged the columns follow the pointer directly, without their glide
  const [resizing, setResizing] = useState(false);
  // Narrow (tablet, phone): the sidebar waits off screen and slides in as a drawer over the main area
  const root = useRef<HTMLDivElement>(null);
  const sideRef = useRef<HTMLElement>(null);
  // The header bar's sidebar part: pointing at the sidebar below it marks it, so its toggle shows (an attribute, no re-render)
  const sideBarRef = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  const narrowNow = useRef(false);
  const [drawer, setDrawer] = useState(false);
  return {
    resizing,
    setResizing,
    root,
    sideRef,
    sideBarRef,
    narrow,
    setNarrow,
    narrowNow,
    drawer,
    setDrawer,
  };
}

export function useColumnObserver(
  drawerState: ReturnType<typeof useDrawer>,
  sizes: ReturnType<typeof useColumnSizes>,
  canvas: ReturnType<typeof useShellPanel>,
  options: ReturnType<typeof shellOptions>,
) {
  const { root, narrowNow, setNarrow, setDrawer } = drawerState;
  const { setAppW } = sizes;
  const { setPaneOpen } = canvas;
  const { defaultPanelOpen } = options;
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    // Same width as the @container ui-as (max-width: 900px) rules below – measured in layout pixels, so a scaled preview stays wide
    const measure = () => {
      setAppW(el.offsetWidth);
      const next = el.offsetWidth <= NARROW;
      if (next === narrowNow.current) return;
      narrowNow.current = next;
      // All in one update, so the drawers never show (or take the focus) for a render in between
      setNarrow(next);
      if (!next) setDrawer(false);
      // Narrow: the right work area waits closed and slides in over the page when asked for
      setPaneOpen(!next && defaultPanelOpen);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
}

export function useSidebarNavigation(
  sizes: ReturnType<typeof useColumnSizes>,
  drawerState: ReturnType<typeof useDrawer>,
  options: ReturnType<typeof shellOptions>,
  canvas: ReturnType<typeof useShellPanel>,
) {
  const { collapsed } = sizes;
  const { narrow, drawer, setDrawer } = drawerState;
  const { railNav, onNavigate } = options;
  const { ws, paneOpen } = canvas;
  // Collapsed on wide screens the sidebar stays as a rail of icons; on narrow ones it's a drawer that hides away
  const rail = collapsed && !narrow && !railNav;
  // The double sidebar's chats stay open – there is nothing to fold
  const sideHidden = narrow ? !drawer : false;
  // The project switcher in the double sidebar's head: all chats, or one project's
  const [project, setProject] = useState<string | null>(null);
  // Narrow: an open drawer is modal – the focus moves into it, the rest of the app waits (inert) behind the scrim,
  // and when it closes the focus goes back to the button that opened it
  const overlay = narrow ? (drawer ? "side" : ws && paneOpen ? "panel" : null) : null;
  const go = (label: string) => {
    setDrawer(false);
    onNavigate?.(label);
  };
  return { rail, sideHidden, project, setProject, overlay, go };
}
