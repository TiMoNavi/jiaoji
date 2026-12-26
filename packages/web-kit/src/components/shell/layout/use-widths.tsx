"use client";

import type { shellOptions } from "../state";
import { useState } from "react";
import { PANE_BASE } from "./limits";

export function useColumnSizes(options: ReturnType<typeof shellOptions>) {
  const { defaultCollapsed, sidebarWidth, panelWidth } = options;
  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  const side = { default: 272, min: 220, max: 380, ...sidebarWidth };
  const base = { default: 360, min: 280, max: 560, ...panelWidth };
  const [sideW, setSideW] = useState(side.default);
  // The app's width: past PANE_BASE the work area's default and widest size grow with it, so it keeps its share
  const [appW, setAppW] = useState(0);
  const grow = Math.max(1, appW / PANE_BASE);
  const pane = {
    min: base.min,
    default: Math.round(base.default * grow),
    max: Math.round(base.max * grow),
  };
  // What you dragged it to – until then it follows the default
  const [paneDrag, setPaneDrag] = useState<number | null>(null);
  const paneW = Math.min(pane.max, Math.max(pane.min, paneDrag ?? pane.default));
  const setPaneW = (w: number) => setPaneDrag(w);
  return { collapsed, setCollapsed, side, sideW, setSideW, setAppW, pane, paneW, setPaneW };
}
