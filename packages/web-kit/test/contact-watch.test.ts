import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ProfileContactSection } from "@jiaoji/schema";
import { ApiFailure } from "@jiaoji/api-client";
import { watchContacts, type ContactSnapshot } from "../src/profile/contact-watch";
import { contactChangeSignal, notifyContactChange } from "../src/profile/contact-events";

const ticket = "fictional-ticket-123";
const panel: ProfileContactSection = {
  state: "friend",
  pub_no: 3,
  grant_id: randomUUID(),
  viewer_id: randomUUID(),
  peer_id: randomUUID(),
  items: [
    { kind: "wechat", ticket },
    { kind: "email", label: "", value: "a@example.test" },
  ],
};
const locked = [{ kind: "wechat" }, { kind: "email" }] as const;
const available: ProfileContactSection = {
  ...panel,
  grant_id: undefined,
  state: "available",
  event_id: randomUUID(),
  items: [...locked],
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    "window",
    Object.assign(new EventTarget(), {
      setTimeout,
      clearTimeout,
      localStorage: { setItem: vi.fn() },
    }),
  );
  vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false }));
  vi.stubGlobal("navigator", { onLine: true });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function start(initial = panel) {
  let last: ContactSnapshot = { masked: [] };
  const update = vi.fn((data: ContactSnapshot) => {
    last = data;
  });
  const read = vi
    .fn<(signal: AbortSignal) => Promise<ProfileContactSection>>()
    .mockResolvedValue(initial);
  const watch = watchContacts({ read, update });
  return { ...watch, read, update, last: () => last };
}

it("同意后原位解锁，重复读取不重绘，换签不断开操作，撤权立即取消旧授权", async () => {
  const watch = start(available);
  await vi.advanceTimersByTimeAsync(0);
  const initial = watch.last().current!;
  watch.read.mockResolvedValue(panel);
  await vi.advanceTimersByTimeAsync(1500);
  expect(initial.signal.aborted).toBe(true);
  const granted = watch.last().current!;
  expect(granted.panel).toEqual(panel);
  await vi.advanceTimersByTimeAsync(4500);
  expect(watch.update).toHaveBeenCalledTimes(2);
  const renewed = {
    ...panel,
    items: [{ kind: "wechat" as const, ticket: ticket + "-2" }, panel.items[1]],
  };
  watch.read.mockResolvedValue(renewed);
  await vi.advanceTimersByTimeAsync(1500);
  expect(watch.last().current?.panel).toEqual(renewed);
  expect(granted.signal.aborted).toBe(false);
  watch.read.mockResolvedValue(available);
  await vi.advanceTimersByTimeAsync(1500);
  expect(granted.signal.aborted).toBe(true);
  expect(watch.last().current?.panel.items).toEqual(locked);
  watch.stop();
});

it("切换窗口、断网、跨窗收紧权限先收回明文和图片，切回后重新核对", async () => {
  const watch = start();
  await vi.advanceTimersByTimeAsync(0);
  const first = watch.last().current!;
  window.dispatchEvent(new Event("blur"));
  expect(first.signal.aborted).toBe(true);
  expect(watch.last()).toEqual({ masked: locked });
  await vi.advanceTimersByTimeAsync(30000);
  expect(watch.read).toHaveBeenCalledTimes(1);
  window.dispatchEvent(new Event("focus"));
  await vi.advanceTimersByTimeAsync(0);
  expect(watch.last().current?.panel).toEqual(panel);
  watch.read.mockResolvedValue({ ...available, items: [] });
  notifyContactChange();
  expect(window.localStorage.setItem).toHaveBeenCalledWith(contactChangeSignal, String(Date.now()));
  window.dispatchEvent(Object.assign(new Event("storage"), { key: contactChangeSignal }));
  expect(watch.last().current).toBeUndefined();
  await vi.advanceTimersByTimeAsync(0);
  expect(watch.last().current?.panel.items).toEqual([]);
  window.dispatchEvent(new Event("offline"));
  expect(watch.last().error).toContain("网络");
  expect(watch.last().current).toBeUndefined();
  watch.stop();
});

it("账号变化、访问被拒、晚到的请求都不能带回旧账号内容或图片地址", async () => {
  const watch = start();
  await vi.advanceTimersByTimeAsync(0);
  let finish!: (value: ProfileContactSection) => void;
  watch.read.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  await vi.advanceTimersByTimeAsync(1500);
  window.dispatchEvent(Object.assign(new Event("storage"), { key: "jiaoji-account-logout" }));
  finish(panel);
  await vi.advanceTimersByTimeAsync(0);
  expect(watch.last()).toMatchObject({ masked: [], error: expect.stringContaining("账号") });
  expect(watch.last().current).toBeUndefined();
  watch.read.mockResolvedValueOnce({ ...panel, viewer_id: randomUUID() });
  watch.retry();
  await vi.advanceTimersByTimeAsync(0);
  expect(watch.last().current).toBeUndefined();
  expect(watch.last().error).toContain("账号");
  watch.read.mockRejectedValueOnce(new ApiFailure("forbidden", "发布已撤回"));
  watch.retry();
  await vi.advanceTimersByTimeAsync(0);
  expect(watch.last()).toEqual({ masked: [], error: "发布已撤回" });
  watch.stop();
  window.dispatchEvent(new Event("focus"));
  await vi.advanceTimersByTimeAsync(30000);
  expect(watch.read).toHaveBeenCalledTimes(4);
});
