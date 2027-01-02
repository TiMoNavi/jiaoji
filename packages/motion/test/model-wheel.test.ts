import type * as React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { ModelWheel } from "../src/effects/model-wheel";

const scene = vi.hoisted(() => ({
  paused: false,
  effect: vi.fn<() => void | (() => void)>(),
}));

// 用可控时钟驱动组件本身的帧循环，按渲染出的 ref 连接尺寸和事件。
vi.mock("react", async (load) => ({
  ...(await load<typeof React>()),
  useEffect: (effect: typeof scene.effect) => (scene.effect = effect),
  useRef: (current: unknown) => ({ current }),
}));
vi.mock("../src/motion-preference", () => ({
  useMotionPreference: () => ({ paused: scene.paused }),
}));

class ElementStub extends EventTarget {
  style = { transform: "", opacity: "", setProperty: vi.fn() };
  attributes = new Set<string>();
  hasAttribute = (key: string) => this.attributes.has(key);
  setAttribute = (key: string) => this.attributes.add(key);
  removeAttribute = (key: string) => this.attributes.delete(key);
  toggleAttribute = (key: string, show: boolean) =>
    show ? this.setAttribute(key) : this.removeAttribute(key);
  querySelector = () => ({ getBoundingClientRect: () => ({ width: 72 }) });
  setPointerCapture = vi.fn();

  pointer(type: string, y: number, pointerType = "mouse") {
    const event = new Event(type);
    this.dispatchEvent(
      Object.assign(event, { button: 0, buttons: 1, pointerType, pointerId: 2, clientY: y }),
    );
  }
}

function clock() {
  vi.useFakeTimers();
  const disconnect = vi.fn();
  const browser = Object.assign(new EventTarget(), {
    clearTimeout,
    setTimeout,
    matchMedia: () => ({ matches: false }),
  });
  vi.stubGlobal("window", browser);
  vi.stubGlobal("document", new EventTarget());
  vi.stubGlobal("requestAnimationFrame", (draw: FrameRequestCallback) =>
    setTimeout(() => draw(performance.now()), 16),
  );
  vi.stubGlobal("cancelAnimationFrame", clearTimeout);
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      disconnect = disconnect;
      constructor(private report: (entry: { isIntersecting: boolean }[]) => void) {}
      observe() {
        this.report([{ isIntersecting: true }]);
      }
    },
  );
  return disconnect;
}

function mount(paused = false) {
  const disconnect = clock();
  scene.paused = paused;
  const root = new ElementStub();
  const rows = Array.from({ length: 9 }, () => new ElementStub());
  const models = rows.map((_, i) => ({
    name: "方向" + i,
    viewBox: "0 0 12 12",
    color: "currentColor",
    d: "M0 0",
  }));
  const tree = ModelWheel({ models, hold: 2000 });
  tree.props.ref.current = root;
  rows.forEach((row, index) => tree.props.children[2].props.children[index].props.ref(row));
  const unmount = scene.effect();
  const selected = () => rows.findIndex((row) => row.hasAttribute("data-active"));
  return { root, rows, selected, unmount, disconnect };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("暂停时保留第一行高亮、圆柱投影和填充宽度，不启动轮转和拖动", () => {
  const { selected, rows, root } = mount(true);
  expect(selected()).toBe(0);
  expect(rows[1]?.style.transform).toContain("rotateX(-20deg)");
  expect(rows[8]?.style.transform).toContain("rotateX(20deg)");
  expect(rows[1]?.style.opacity).toBe(String(Math.cos(Math.PI / 9) ** 1.6));
  expect(root.style.setProperty).toHaveBeenCalledWith("--ui-mw-fill-w", "100px");
  root.pointer("pointerdown", 10);
  expect(root.setPointerCapture).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it("停留结束后向下滚一行，越过首行时选中末行，卸载后清空计时器和事件", () => {
  const { selected, root, unmount, disconnect } = mount();
  vi.advanceTimersByTime(1999);
  expect(selected()).toBe(0);
  vi.advanceTimersByTime(1800);
  expect(selected()).toBe(8);
  unmount?.();
  expect(disconnect).toHaveBeenCalledOnce();
  root.pointer("pointerdown", 20);
  expect(root.setPointerCapture).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it("触摸不抢滚动，鼠标拖过一格后失去捕获也会停到整行", () => {
  const { root, selected, unmount } = mount();
  root.pointer("pointerdown", 100, "touch");
  expect(root.setPointerCapture).not.toHaveBeenCalled();
  root.pointer("pointerdown", 100);
  expect(root.setPointerCapture).toHaveBeenCalledWith(2);
  expect(root.hasAttribute("data-dragging")).toBe(true);
  vi.advanceTimersByTime(500);
  root.pointer("pointermove", 56);
  root.pointer("lostpointercapture", 56);
  expect(root.hasAttribute("data-dragging")).toBe(false);
  vi.advanceTimersByTime(1200);
  expect(selected()).toBe(1);
  unmount?.();
});

it("悬停期间不轮转，离开后重新计算停留时间", () => {
  const { root, selected, unmount } = mount();
  root.pointer("pointerenter", 30);
  vi.advanceTimersByTime(3300);
  expect(selected()).toBe(0);
  root.pointer("pointerleave", 30);
  vi.advanceTimersByTime(3300);
  expect(selected()).toBe(8);
  unmount?.();
});
