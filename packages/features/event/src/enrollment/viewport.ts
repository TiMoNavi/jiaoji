import { useLayoutEffect, useRef } from "react";

// 有的手机弹出键盘只会挪动可见区域，100dvh 仍然包括键盘背后的空间。
export function followViewport(host: HTMLElement, view: VisualViewport) {
  function reset() {
    host.style.removeProperty("--en-top");
    host.style.removeProperty("--en-height");
  }
  function fit() {
    // 捏合放大时让浏览器平移整页，避免表单跟着手指跑。
    if (view.scale !== 1 || !view.height) return reset();
    host.style.setProperty("--en-top", Math.max(0, view.offsetTop) + "px");
    host.style.setProperty("--en-height", view.height + "px");
  }
  function resize() {
    fit();
    const field = host.querySelector<HTMLElement>(":is(input, select, textarea):focus");
    if (view.scale === 1) field?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  fit();
  view.addEventListener("resize", resize);
  view.addEventListener("scroll", fit);
  return () => {
    view.removeEventListener("resize", resize);
    view.removeEventListener("scroll", fit);
    reset();
  };
}

export function useEnrollmentViewport<T extends HTMLElement>() {
  const frame = useRef<T>(null);
  useLayoutEffect(() => {
    const host = frame.current?.closest<HTMLElement>(".en-dialog") ?? frame.current?.parentElement;
    if (host && window.visualViewport) return followViewport(host, window.visualViewport);
  }, []);
  return frame;
}
