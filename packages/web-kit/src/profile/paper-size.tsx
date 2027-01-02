"use client";

import { useLayoutEffect } from "react";

// 先由容器样式选定纸面。浏览器只缩放最终图文，避免不同手机对字体的小数舍入改变断行。
function fit(viewport: HTMLElement, canvas: HTMLElement) {
  const width = canvas.offsetWidth;
  const shown = Math.min(viewport.clientWidth, width);
  if (!shown) return;
  const scale = shown / width;
  const height = parseFloat(getComputedStyle(canvas).height);
  viewport.style.setProperty("--paper-scale", String(scale));
  viewport.style.setProperty("--paper-shown", shown + "px");
  viewport.style.setProperty("--paper-height", Math.ceil(height * scale) + "px");
  viewport.dataset.fitted = "";
}

export function PaperSize({ rootId }: { rootId: string }) {
  useLayoutEffect(() => {
    const root = document.getElementById(rootId);
    const viewport = root?.closest<HTMLElement>(".profile-document");
    const canvas = root?.querySelector<HTMLElement>(".amber-main");
    if (!viewport || !canvas) return;
    const observer = new ResizeObserver(() => fit(viewport, canvas));
    fit(viewport, canvas);
    observer.observe(viewport);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [rootId]);
  return null;
}
