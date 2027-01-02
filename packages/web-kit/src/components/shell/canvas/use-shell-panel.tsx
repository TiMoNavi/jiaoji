"use client";

import type { shellOptions } from "../state";
import { useEffect, useRef, useState } from "react";
import { isWorkArea, useWorkArea } from "./state";
import type { WorkAreaOptions } from "./types";
import type { useDrawer } from "../layout/use-drawer";

export function useShellPanel(options: ReturnType<typeof shellOptions>) {
  const { defaultPanelOpen, workArea, panelTitle, panelHeading, panel } = options;
  const [paneOpen, setPaneOpen] = useState(defaultPanelOpen);
  // The work area's tabs: the screen's workspace, or a plain panel as its one tab
  const given = isWorkArea(workArea) ? workArea : null;
  const own = useWorkArea(
    given
      ? undefined
      : ((workArea as WorkAreaOptions | undefined) ?? {
          tabs: [{ id: "panel", title: panelTitle, label: panelHeading, content: panel }],
        }),
  );
  const ws = given ?? (workArea || panel ? own : null);
  const wsCount = ws?.state.tabs.length ?? 0;
  const wsReveal = ws?.state.reveal ?? 0;
  return { paneOpen, setPaneOpen, given, own, ws, wsCount, wsReveal };
}

export function usePanelActions(
  canvas: ReturnType<typeof useShellPanel>,
  drawerState: ReturnType<typeof useDrawer>,
) {
  const { wsReveal, setPaneOpen, wsCount, ws, paneOpen } = canvas;
  const { root } = drawerState;
  // Something asked to be seen in the work area – an artifact opened from the page: it opens if it's folded away
  useEffect(() => {
    if (wsReveal) setPaneOpen(true);
  }, [wsReveal]);
  // The last tab closed: the work area folds away and the focus moves to the button that brings it back – with the
  // screen's own tabs again
  const tabsBefore = useRef(wsCount);
  const foldFocus = useRef(false);
  useEffect(() => {
    const was = tabsBefore.current;
    tabsBefore.current = wsCount;
    if (!ws || was === 0 || wsCount > 0) return;
    foldFocus.current = true;
    setPaneOpen(false);
  }, [wsCount]);
  useEffect(() => {
    if (paneOpen || !foldFocus.current) return;
    foldFocus.current = false;
    root.current
      ?.querySelector<HTMLElement>(":scope > .ui-as-panel-open")
      ?.focus({ preventScroll: true });
  }, [paneOpen]);
  const openPane = () => {
    if (ws && ws.state.tabs.length === 0) ws.state.reset();
    setPaneOpen(true);
  };
  return { openPane };
}
