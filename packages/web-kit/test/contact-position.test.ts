import { afterEach, expect, it, vi } from "vitest";
import { keepContactPosition } from "../src/profile/contact-position";

afterEach(() => vi.unstubAllGlobals());

function watchSize() {
  let resize!: () => void;
  const disconnect = vi.fn();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe() {}
      disconnect = disconnect;
    },
  );
  return { resize: () => resize(), disconnect };
}

function fractionalPaper(viewport: number, content: number) {
  watchSize();
  let natural = content + 100,
    top = 0;
  const style = { height: "" };
  const height = () => natural + (parseInt(style.height) || 0);
  const spacer = {
    style,
    getBoundingClientRect: () => ({ top: natural - top }),
  } as unknown as HTMLElement;
  const node = Object.assign(new EventTarget(), {
    children: [{}, spacer],
    clientHeight: Math.round(viewport),
    getBoundingClientRect: () => ({ top: 0 }),
  }) as unknown as HTMLElement;
  Object.defineProperties(node, {
    scrollHeight: { get: () => Math.round(height()) },
    scrollTop: {
      get: () => top,
      set: (value: number) => {
        top = Math.min(value, height() - viewport);
      },
    },
  });
  const position = { top: 251 };
  const stop = keepContactPosition(node, spacer, position);
  natural = content;
  node.scrollTop = position.top;
  return { node, position, stop };
}

it.each([
  [686.625, 875, 188.375],
  [687, 874.625, 187.625],
])(
  "实际视高 %s、纸面高 %s 时容纳两侧的文末舍入误差，主动上滚 1px 不被拉回",
  (viewport, content, clamped) => {
    const { node, position, stop } = fractionalPaper(viewport, content);
    expect(node.scrollHeight - node.clientHeight).toBe(188);
    expect(node.scrollTop).toBe(clamped);
    node.dispatchEvent(new Event("scroll"));
    expect(position.top).toBe(251);
    expect(node.scrollTop).toBe(251);
    node.scrollTop -= 1;
    node.dispatchEvent(new Event("scroll"));
    expect(position.top).toBe(250);
    expect(node.scrollTop).toBe(250);
    stop();
  },
);

it("长画像首帧过短时保留原位置，同意和解除改变底栏后仍在原处，滚离底部会回收余量", () => {
  const { resize, disconnect } = watchSize();
  let height = 1290,
    top = 0;
  const style = { height: "" };
  const extra = () => parseInt(style.height) || 0;
  const spacer = {
    style,
    getBoundingClientRect: () => ({ top: height - top }),
  } as unknown as HTMLElement;
  const node = Object.assign(new EventTarget(), {
    children: [{}, spacer],
    clientHeight: 600,
    getBoundingClientRect: () => ({ top: 0 }),
  }) as unknown as HTMLElement;
  Object.defineProperty(node, "scrollTop", {
    get: () => top,
    set: (value: number) => {
      top = Math.min(value, height + extra() - node.clientHeight);
    },
  });
  const position = { top: 1000 };
  const stop = keepContactPosition(node, spacer, position);
  expect(top).toBe(1000);
  expect(extra()).toBe(310);
  height = 1600;
  resize();
  expect(extra()).toBe(0);
  Object.assign(node, { clientHeight: 700 });
  resize();
  expect(top).toBe(1000);
  expect(extra()).toBe(100);
  top = 800;
  node.dispatchEvent(new Event("scroll"));
  expect(position.top).toBe(800);
  expect(extra()).toBe(0);
  stop();
  expect(disconnect).toHaveBeenCalledOnce();
});
