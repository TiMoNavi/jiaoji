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

function watchMenu(menu: HTMLDetailsElement | null) {
  if (!menu) return () => {};
  const closeOutside = (event: Event) => {
    if (menu.open && !menu.contains(event.target as Node)) menu.open = false;
  };
  const dismiss = (event: KeyboardEvent) => {
    if (!menu.open || event.key !== "Escape") return;
    event.preventDefault();
    menu.open = false;
    menu.querySelector("summary")?.focus();
  };
  document.addEventListener("pointerdown", closeOutside);
  document.addEventListener("focusin", closeOutside);
  menu.addEventListener("keydown", dismiss);
  return () => {
    document.removeEventListener("pointerdown", closeOutside);
    document.removeEventListener("focusin", closeOutside);
    menu.removeEventListener("keydown", dismiss);
  };
}

type RuntimeProps = { rootId: string; embedded: boolean; sections: string };

// 访谈会增删栏目。目录变动后重新监听新节点，嵌入版的位置由 CSS 跟随各自的滚动容器。
export function AmberRuntime({ rootId, embedded, sections }: RuntimeProps) {
  useEffect(() => {
    const root = document.getElementById(rootId);
    if (!root) return;
    const sidebar = root.querySelector<HTMLElement>("#sidebar");
    const observer = observeSections(root);
    if (embedded) {
      const stop = watchMenu(root.querySelector<HTMLDetailsElement>(".paper-contents"));
      return () => {
        stop();
        observer.disconnect();
      };
    }
    const position = () => positionSidebar(root, sidebar);
    position();
    window.addEventListener("scroll", position, { passive: true });
    window.addEventListener("resize", position, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", position);
      window.removeEventListener("resize", position);
    };
  }, [rootId, embedded, sections]);
  return null;
}
