import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { inViewport, reviewVisible } from "../src/lib/visible-review";

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
  vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
function visibility(hidden: boolean) {
  Object.assign(document, { hidden });
  document.dispatchEvent(new Event("visibilitychange"));
}

it("屏幕外和已折叠的卡片不触发资料核对", () => {
  Object.assign(window, { innerWidth: 390, innerHeight: 844 });
  const visible = (top: number, left = 0, width = 100) =>
    inViewport({
      getBoundingClientRect: () => ({
        width,
        height: 200,
        top,
        bottom: top + 200,
        left,
        right: left + width,
      }),
    } as Element);
  expect(visible(843)).toBe(true);
  expect(visible(844)).toBe(false);
  expect(visible(-200)).toBe(false);
  expect(visible(0, 390)).toBe(false);
  expect(visible(0, 0, 0)).toBe(false);
});

it("前台复核等上一次完成才计时，拒绝后停止，切回后台和销毁取消迟到结果", async () => {
  const requests: Array<{ signal: AbortSignal; done: (value: string) => void }> = [];
  const accept = vi.fn((value: string) => value !== "expired");
  const conceal = vi.fn();
  const stop = reviewVisible({
    read: (signal) => new Promise<string>((done) => requests.push({ signal, done })),
    accept,
    conceal,
    fail: vi.fn(),
  });
  await vi.advanceTimersByTimeAsync(90_000);
  expect(requests).toHaveLength(1);
  requests[0]!.done("initial");
  await vi.advanceTimersByTimeAsync(29_999);
  expect(requests).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1);
  visibility(true);
  expect(requests[1]!.signal.aborted).toBe(true);
  expect(conceal).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(requests).toHaveLength(2);
  visibility(false);
  visibility(false);
  expect(requests).toHaveLength(3);
  requests[2]!.done("expired");
  requests[1]!.done("stale");
  await vi.advanceTimersByTimeAsync(60_000);
  expect(requests).toHaveLength(3);
  expect(accept.mock.calls).toEqual([["initial"], ["expired"]]);
  stop();
  expect(requests[2]!.signal.aborted).toBe(true);
});

it("后台初次进入不读，浏览器往返恢复不重复请求，卸载后忽略失败", async () => {
  visibility(true);
  let reject!: (error: unknown) => void;
  const fail = vi.fn();
  const read = vi.fn(
    () =>
      new Promise<never>((_, cancel) => {
        reject = cancel;
      }),
  );
  const stop = reviewVisible({ read, fail, accept: () => true, conceal: vi.fn() });
  expect(read).not.toHaveBeenCalled();
  visibility(false);
  window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
  expect(read).toHaveBeenCalledOnce();
  stop();
  reject(new Error("晚到的网络错误"));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(fail).not.toHaveBeenCalled();
  visibility(true);
  visibility(false);
  expect(read).toHaveBeenCalledOnce();
});
