import { useLayoutEffect, useRef } from "react";

// 在原始画布上量字。缩放只改变外观，不能让一张卡换行或换内容。
export function useWholeRows<T extends HTMLElement>() {
  const slot = useRef<T>(null);
  useLayoutEffect(() => {
    const root = slot.current;
    if (!root) return;
    function fit() {
      if (!root) return;
      const rows = Array.from(root.children).filter((row) => row instanceof HTMLElement);
      for (const row of rows) row.hidden = false;
      const heights = rows.map((row) => parseFloat(getComputedStyle(row).height));
      let space = parseFloat(getComputedStyle(root).height);
      rows.forEach((row, index) => {
        const height = heights[index]!;
        row.hidden = height > space + 0.01;
        if (!row.hidden) space -= height;
      });
    }
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(root);
    document.fonts?.addEventListener("loadingdone", fit);
    return () => {
      observer.disconnect();
      document.fonts?.removeEventListener("loadingdone", fit);
    };
  });
  return slot;
}
