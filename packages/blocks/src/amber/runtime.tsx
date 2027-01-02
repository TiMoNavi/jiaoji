"use client";

import { useEffect } from "react";

function observeSections(root: HTMLElement) {
  const links = new Map<string, Element>();
  root
    .querySelectorAll<HTMLAnchorElement>("#contents a")
    .forEach((a) => links.set(a.hash.slice(1), a));
  const sections = [...links.keys()]
    .map((id) => root.querySelector(`#${CSS.escape(id)}`))
    .filter((n): n is Element => !!n);

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        links.forEach((a) => a.removeAttribute("aria-current"));
        links.get(entry.target.id)?.setAttribute("aria-current", "location");
      }
    },
    { rootMargin: "-18% 0px -55%" },
  );
  sections.forEach((n) => observer.observe(n));
  return observer;
}

function positionSidebar(root: HTMLElement, sidebar: HTMLElement | null) {
  if (!sidebar) return;
  const zoom = Math.min(1, root.getBoundingClientRect().width / 1440) || 1;
  const top = Math.max(64, 400 - window.scrollY / zoom);
  sidebar.style.top = `${top}px`;
  sidebar.style.maxHeight = `${Math.max(0, window.innerHeight / zoom - top)}px`;
}

/**
 * 整页模式下的浏览器端行为（template.js 末尾那几段）：
 * - 目录栏随滚动上移，高度不超过窗口；
 * - 滚到哪一节，目录里对应的链接标成当前。
 * 缩放（整页按宽度等比缩小）已改成纯 CSS（amber.css 末尾的 .amber-fit），不需要脚本。
 */
export function AmberRuntime({ rootId }: { rootId: string }) {
  useEffect(() => {
    const root = document.getElementById(rootId);
    if (!root) return;
    const sidebar = root.querySelector<HTMLElement>("#sidebar");
    const observer = observeSections(root);
    const position = () => positionSidebar(root, sidebar);
    position();
    window.addEventListener("scroll", position, { passive: true });
    window.addEventListener("resize", position, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", position);
      window.removeEventListener("resize", position);
    };
  }, [rootId]);
  return null;
}
