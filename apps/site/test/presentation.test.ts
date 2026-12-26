import { afterEach, expect, it, vi } from "vitest";
import { listenForNavigation, sceneIndex } from "../components/presentation-input";

afterEach(() => vi.unstubAllGlobals());

function input(target: EventTarget, type: string, fields: Record<string, unknown>) {
  const event = Object.assign(new Event(type, { cancelable: true }), fields);
  target.dispatchEvent(event);
  return event.defaultPrevented;
}

function setup() {
  const clock = { current: 1000 };
  const lockedUntil = { current: 0 };
  const keyboard = Object.assign(new EventTarget(), {
    querySelector: () => null,
    closest: () => null,
  });
  vi.stubGlobal("document", keyboard);
  vi.stubGlobal("performance", { now: () => clock.current });
  const panel = Object.assign(new EventTarget() as HTMLDivElement, {
    closest: () => null,
    scrollHeight: 1400,
    clientHeight: 600,
    scrollTop: 0,
    scrollBy: vi.fn(),
  });
  const goTo = vi.fn();
  const stop = listenForNavigation(panel, {
    activeRef: { current: 1 },
    panels: { current: [null, panel] },
    lockedUntil,
    goTo,
  });
  const wheel = (deltaY: number) => input(panel, "wheel", { deltaY, deltaX: 0, deltaMode: 0 });
  const touch = (type: string, clientY: number, clientX = 10) =>
    input(panel, type, { touches: [{ clientX, clientY }] });
  return { clock, lockedUntil, keyboard, panel, goTo, stop, wheel, touch };
}

it("活动演示的深链接和社区指向同一页，未知锚点不跳转", () => {
  expect(sceneIndex("demo-event")).toBe(4);
  expect(sceneIndex("community")).toBe(4);
  expect(sceneIndex("unknown")).toBe(-1);
});

it("先读完长页，再按方向键翻到下一页；解除监听后不再接管输入", () => {
  const { keyboard, panel, goTo, stop } = setup();
  expect(input(keyboard, "keydown", { key: "ArrowDown" })).toBe(true);
  expect(panel.scrollBy).toHaveBeenCalledWith({ top: 90, behavior: "instant" });
  expect(goTo).not.toHaveBeenCalled();
  panel.scrollTop = 800;
  input(keyboard, "keydown", { key: "ArrowDown" });
  expect(goTo).toHaveBeenCalledWith(2, true, "start");
  stop();
  expect(input(keyboard, "keydown", { key: "Home" })).toBe(false);
  expect(goTo).toHaveBeenCalledTimes(1);
});

it("滚轮到达边缘才累计，一次连续滚动只翻一页，停顿后可反向翻页", () => {
  const { panel, clock, goTo, wheel, stop } = setup();
  expect(wheel(70)).toBe(false);
  panel.scrollTop = 800;
  expect(wheel(64)).toBe(true);
  expect(goTo).not.toHaveBeenCalled();
  wheel(1);
  wheel(100);
  expect(goTo).toHaveBeenCalledTimes(1);
  expect(goTo).toHaveBeenCalledWith(2, true, "start");
  panel.scrollTop = 0;
  clock.current += 351;
  wheel(-65);
  expect(goTo).toHaveBeenLastCalledWith(0, true, "end");
  stop();
  expect(wheel(-100)).toBe(false);
});

it("起点在内容中间的手势和横滑不翻页，纵向越过边缘一次只切一页", () => {
  const { panel, goTo, touch, stop } = setup();
  panel.scrollTop = 450;
  touch("touchstart", 200);
  panel.scrollTop = 800;
  expect(touch("touchmove", 70)).toBe(false);
  touch("touchend", 70);
  touch("touchstart", 200);
  expect(touch("touchmove", 150, 170)).toBe(false);
  expect(goTo).not.toHaveBeenCalled();
  touch("touchmove", 135);
  touch("touchmove", 80);
  expect(goTo).toHaveBeenCalledExactlyOnceWith(2, true, "start");
  stop();
});

it("过场中开始的触摸在过场结束后仍然被消费，松手后再滑才翻页", () => {
  const { clock, lockedUntil, goTo, touch, stop } = setup();
  lockedUntil.current = 1100;
  touch("touchstart", 100);
  clock.current = 1500;
  expect(touch("touchmove", 210)).toBe(true);
  expect(goTo).not.toHaveBeenCalled();
  touch("touchcancel", 210);
  touch("touchstart", 100);
  touch("touchmove", 165);
  expect(goTo).toHaveBeenCalledExactlyOnceWith(0, true, "end");
  stop();
});
