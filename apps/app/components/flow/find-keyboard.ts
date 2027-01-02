import { useEffect, useRef } from "react";

export function viewportSpace(top: number, height: number, offsetTop: number) {
  return {
    height: Math.max(0, Math.floor(height + offsetTop - top)),
    inset: Math.max(0, Math.ceil(offsetTop - top)),
  };
}

/** 软键盘会改变可见高度，有些浏览器也会把整个视口向上卷动。 */
export function useFindViewport() {
  const stage = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = stage.current;
    if (!node) return;
    const view = window.visualViewport;
    const fit = () => {
      const top = node.getBoundingClientRect().top;
      const { height, inset } = viewportSpace(
        top,
        view?.height ?? window.innerHeight,
        view?.offsetTop ?? 0,
      );
      node.style.setProperty("--find-height", height + "px");
      node.style.setProperty("--find-inset", inset + "px");
    };
    fit();
    const observer = new ResizeObserver(fit);
    if (node.parentElement) observer.observe(node.parentElement);
    view?.addEventListener("resize", fit);
    view?.addEventListener("scroll", fit);
    window.addEventListener("resize", fit);
    return () => {
      observer.disconnect();
      view?.removeEventListener("resize", fit);
      view?.removeEventListener("scroll", fit);
      window.removeEventListener("resize", fit);
    };
  }, []);
  return stage;
}
