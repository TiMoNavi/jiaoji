import { useLayoutEffect, useRef } from "react";

type Kind = "sheet" | "slip";
const height = (item: HTMLElement) => parseFloat(getComputedStyle(item).height);

function priority(section: HTMLElement) {
  if (section.querySelector(".timeline")) return 0;
  if (section.id.endsWith("-needs")) return 1;
  return 2;
}

function reserveStory(sheet: HTMLElement, root: HTMLElement, rows: HTMLElement[]) {
  const story = rows[0];
  if (!story?.querySelector(".timeline") || height(story) <= height(root) + 0.01) return;
  // 先给完整短句腾出位置。旧原句实在太长时保留原文，独立滚动经历区。
  const available = height(root);
  sheet.dataset.storyFocus = "";
  if (height(story) <= height(root) + 0.01) return;
  // 标题、时间和至少三行原话都放得下时，不必再让出封面与标签。
  if (available >= 160) delete sheet.dataset.storyFocus;
  sheet.dataset.storyScroll = "";
}

// 先调整字号和间距。已确认的短句和标题作为一项一起留位，不能只剩项目名称。
function arrange(sheet: HTMLElement, root: HTMLElement, rows: HTMLElement[], density: string) {
  sheet.removeAttribute("data-packed");
  delete sheet.dataset.storyFocus;
  delete sheet.dataset.storyScroll;
  const fits = () => rows.reduce((sum, row) => sum + height(row), 0) <= height(root) + 0.01;
  const sizes = ["few", "mid", "rich"];
  for (const size of sizes.slice(sizes.indexOf(density))) {
    sheet.dataset.density = size;
    if (fits()) return;
  }
  sheet.dataset.packed = "";
  rows.sort((a, b) => priority(a) - priority(b));
  reserveStory(sheet, root, rows);
}

function fitRows(root: HTMLElement, kind: Kind, density: string) {
  const rows = Array.from(root.children).filter((row) => row instanceof HTMLElement);
  if (!rows.length) return;
  for (const row of rows) row.hidden = false;
  if (kind === "sheet") {
    const sheet = root.parentElement!;
    arrange(sheet, root, rows, density);
    if (sheet.hasAttribute("data-story-scroll")) {
      for (const row of rows.slice(1)) row.hidden = true;
      return;
    }
  }
  const heights = rows.map(height);
  let space = height(root);
  rows.forEach((row, index) => {
    const size = heights[index]!;
    row.hidden = size > space + 0.01;
    if (!row.hidden) space -= size;
  });
}

// 测量固定画布，避开 CSS transform 后的小数误差。字体加载和外框改变时重排。
export function useWholeRows<T extends HTMLElement>(kind: Kind, density = "rich") {
  const slot = useRef<T>(null);
  useLayoutEffect(() => {
    const root = slot.current;
    if (!root) return;
    const fit = () => fitRows(root, kind, density);
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(root.parentElement!);
    document.fonts?.addEventListener("loadingdone", fit);
    return () => {
      observer.disconnect();
      document.fonts?.removeEventListener("loadingdone", fit);
    };
  });
  return slot;
}
