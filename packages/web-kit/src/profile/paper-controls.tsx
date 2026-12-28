"use client";

import { useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ZoomIn, ZoomOut } from "lucide-react";
import { followRail, watchPaper } from "./paper-zoom";

export function PaperControls({ rootId }: { rootId: string }) {
  const [toolbar, setToolbar] = useState<HTMLElement>();
  const [large, setLarge] = useState(false);
  useLayoutEffect(() => {
    const root = document.getElementById(rootId);
    const viewport = root?.closest<HTMLElement>(".profile-document");
    const canvas = root?.querySelector<HTMLElement>(".amber-main");
    if (!root || !viewport || !canvas) return;
    const buttons = root.querySelector<HTMLElement>(".topbar-inner");
    if (buttons && !viewport.closest(".share-paper")) setToolbar(buttons);
    return watchPaper(viewport, canvas, setLarge);
  }, [rootId]);
  useLayoutEffect(() => {
    if (large && toolbar) return followRail(toolbar);
  }, [large, toolbar]);
  if (!toolbar) return null;
  return createPortal(
    <button
      className="paper-zoom"
      type="button"
      title="点正文也能放大或还原，还可双指缩放"
      aria-label={large ? "还原说明书" : "放大说明书"}
    >
      {large ? <ZoomOut size={18} aria-hidden /> : <ZoomIn size={18} aria-hidden />}
      {large ? "还原" : "放大"}
    </button>,
    toolbar,
  );
}
