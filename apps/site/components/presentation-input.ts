import type { RefObject } from "react";

export const scenes = [
  { id: "top", title: "交集", hint: "办好线下活动，认识对的人" },
  { id: "people", title: "同场伙伴", hint: "不同的技能，相近的热爱" },
  { id: "profile", title: "AI 画像", hint: "从作品和经历到个人主页" },
  { id: "recommendations", title: "AI 推荐", hint: "此刻值得认识谁，为什么" },
  { id: "community", title: "活动现场", hint: "看日程、找同伴、一起做项目" },
  { id: "invitation", title: "加入活动", hint: "办一场活动，或输入邀请码参加" },
];
const controls =
  'input,textarea,select,button,a,[contenteditable="true"],[role="dialog"],[role="group"][tabindex]:not(.presentation-panel),[data-no-page-turn]';

export type NavigateScene = (next: number, updateUrl?: boolean, align?: "start" | "end") => void;
type Navigation = {
  activeRef: RefObject<number>;
  panels: RefObject<(HTMLDivElement | null)[]>;
  lockedUntil: RefObject<number>;
  goTo: NavigateScene;
};

export function sceneIndex(id: string) {
  return id === "demo-event" ? 4 : scenes.findIndex((scene) => scene.id === id);
}

const canScroll = (panel: HTMLElement, delta: number) =>
  delta > 0 ? panel.scrollTop + panel.clientHeight < panel.scrollHeight - 3 : panel.scrollTop > 3;
const ownsScroll = (target: Element, panel: HTMLElement) => {
  if (
    target.closest(
      'input,textarea,select,[contenteditable="true"],[role="log"],[data-no-page-turn],[role="dialog"]',
    )
  )
    return true;
  let node: HTMLElement | null = target as HTMLElement;
  while (node && node !== panel) {
    if (
      node.scrollHeight > node.clientHeight + 2 &&
      /auto|scroll/.test(getComputedStyle(node).overflowY)
    )
      return true;
    node = node.parentElement;
  }
  return false;
};

function linkHandler({ activeRef, panels, goTo }: Navigation) {
  return (event: MouseEvent) => {
    if (
      event.defaultPrevented ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0
    )
      return;
    const link = (event.target as Element).closest<HTMLAnchorElement>('a[href^="#"]');
    if (!link || link.closest('[role="dialog"]')) return;
    const id = link.hash.slice(1);
    const next = sceneIndex(id);
    if (next < 0) return;
    event.preventDefault();
    goTo(next);
    if (link.matches(".skip-link")) {
      requestAnimationFrame(() => {
        if (activeRef.current === next) panels.current[next]?.focus({ preventScroll: true });
      });
    }
    if (next === activeRef.current) panels.current[next]?.scrollTo({ top: 0, behavior: "instant" });
  };
}

function keyHandler({ activeRef, panels, goTo }: Navigation) {
  return (event: KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      document.querySelector('[role="dialog"]') ||
      (event.target as Element).closest(controls)
    )
      return;
    const delta = ["PageDown", "ArrowDown"].includes(event.key)
      ? 1
      : ["PageUp", "ArrowUp"].includes(event.key)
        ? -1
        : 0;
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? scenes.length - 1
          : activeRef.current + delta;
    if (!delta && !["Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const panel = panels.current[activeRef.current];
    if (panel && ["ArrowDown", "ArrowUp"].includes(event.key) && canScroll(panel, delta)) {
      panel.scrollBy({ top: delta * 90, behavior: "instant" });
      return;
    }
    goTo(next, true, delta < 0 ? "end" : "start");
  };
}

type WheelState = { lastWheel: number; accumulation: number; consumed: boolean };

function canNavigate(state: WheelState, lockedUntil: number, event: WheelEvent) {
  const now = performance.now();
  // Keep the gesture consumed across a busy render during the transition.
  if (now < lockedUntil) {
    state.lastWheel = now;
    event.preventDefault();
    return false;
  }
  if (now - state.lastWheel > 350) {
    state.accumulation = 0;
    state.consumed = false;
  }
  state.lastWheel = now;
  if (state.consumed) {
    event.preventDefault();
    return false;
  }
  return true;
}

function wheelHandler({ activeRef, panels, lockedUntil, goTo }: Navigation) {
  const state: WheelState = { lastWheel: 0, accumulation: 0, consumed: false };
  return (event: WheelEvent) => {
    if (event.ctrlKey || event.defaultPrevented || document.querySelector('[role="dialog"]'))
      return;
    if (Math.abs(event.deltaX) > Math.abs(event.deltaY) || !event.deltaY) return;
    const panel = panels.current[activeRef.current];
    if (!panel || ownsScroll(event.target as Element, panel)) return;
    if (!canNavigate(state, lockedUntil.current, event)) return;
    const delta =
      event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? panel.clientHeight : 1);
    if (!delta) return;
    if (canScroll(panel, delta)) {
      state.accumulation = 0;
      return;
    }
    event.preventDefault();
    if (Math.sign(state.accumulation) !== Math.sign(delta)) state.accumulation = 0;
    state.accumulation += delta;
    if (Math.abs(state.accumulation) >= 65) {
      state.consumed = true;
      goTo(activeRef.current + Math.sign(delta), true, delta < 0 ? "end" : "start");
      state.accumulation = 0;
    }
  };
}

type Swipe = {
  x: number;
  y: number;
  atTop: boolean;
  atBottom: boolean;
  consumed: boolean;
};

function swipeStart(
  event: TouchEvent,
  { panels, activeRef, lockedUntil }: Navigation,
): Swipe | null {
  const panel = panels.current[activeRef.current];
  if (
    event.touches.length !== 1 ||
    !panel ||
    ownsScroll(event.target as Element, panel) ||
    document.querySelector('[role="dialog"]')
  )
    return null;
  const touch = event.touches[0];
  return {
    x: touch.clientX,
    y: touch.clientY,
    atTop: !canScroll(panel, -1),
    atBottom: !canScroll(panel, 1),
    consumed: performance.now() < lockedUntil.current,
  };
}

function touchHandlers(navigation: Navigation) {
  const { goTo, activeRef } = navigation;
  let gesture: Swipe | null = null;
  const handleTouchStart = (event: TouchEvent) => {
    gesture = swipeStart(event, navigation);
  };
  const handleTouchMove = (event: TouchEvent) => {
    if (!gesture) return;
    if (event.touches.length !== 1) {
      gesture = null;
      return;
    }
    const touch = event.touches[0];
    const dx = touch.clientX - gesture.x,
      dy = touch.clientY - gesture.y;
    if (Math.abs(dx) > Math.abs(dy)) return;
    if (gesture.consumed) {
      if (event.cancelable) event.preventDefault();
      return;
    }
    // A gesture must start at the content edge; long-page reading stays native.
    if (!(dy < 0 ? gesture.atBottom : gesture.atTop)) return;
    if (event.cancelable) event.preventDefault();
    if (Math.abs(dy) < 65) return;
    gesture.consumed = true;
    goTo(activeRef.current + (dy < 0 ? 1 : -1), true, dy > 0 ? "end" : "start");
  };
  const handleTouchEnd = () => {
    gesture = null;
  };
  return { handleTouchStart, handleTouchMove, handleTouchEnd };
}

export function listenForNavigation(root: HTMLElement | null, navigation: Navigation) {
  const handleLink = linkHandler(navigation);
  const handleKey = keyHandler(navigation);
  const handleWheel = wheelHandler(navigation);
  const { handleTouchStart, handleTouchMove, handleTouchEnd } = touchHandlers(navigation);
  document.addEventListener("click", handleLink);
  document.addEventListener("keydown", handleKey);
  root?.addEventListener("wheel", handleWheel, { passive: false });
  root?.addEventListener("touchstart", handleTouchStart, { passive: true });
  root?.addEventListener("touchmove", handleTouchMove, { passive: false });
  root?.addEventListener("touchend", handleTouchEnd);
  root?.addEventListener("touchcancel", handleTouchEnd);
  return () => {
    document.removeEventListener("click", handleLink);
    document.removeEventListener("keydown", handleKey);
    root?.removeEventListener("wheel", handleWheel);
    root?.removeEventListener("touchstart", handleTouchStart);
    root?.removeEventListener("touchmove", handleTouchMove);
    root?.removeEventListener("touchend", handleTouchEnd);
    root?.removeEventListener("touchcancel", handleTouchEnd);
  };
}
