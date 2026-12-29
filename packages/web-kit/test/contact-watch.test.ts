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

it.each(["not_found", "conflict"] as const)(
  "解除恰逢服务复核返回 %s，立即隐藏后仅补查一次再恢复正常轮询",
  async (code) => {
    const watch = start();
    await vi.advanceTimersByTimeAsync(0);
    const previous = watch.last().current!;
    watch.read
      .mockRejectedValueOnce(new ApiFailure(code, "读完时授权变化"))
      .mockResolvedValue(available);
    await vi.advanceTimersByTimeAsync(1500);
    expect(previous.signal.aborted).toBe(true);
    expect(watch.last().current).toBeUndefined();
    expect(watch.last().masked).toEqual([]);
    await vi.advanceTimersByTimeAsync(499);
    expect(watch.read).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(watch.last().current?.panel).toEqual(available);
    await vi.advanceTimersByTimeAsync(1500);
    expect(watch.read).toHaveBeenCalledTimes(4);
    watch.stop();
  },
);

it("图片恰好失效时收回旧图与文字，再按最新权限读回遮住的种类", async () => {
  const watch = start();
  await vi.advanceTimersByTimeAsync(0);
  const previous = watch.last().current!;
  watch.read.mockResolvedValue(available);
  watch.imageFailed(previous);
  expect(previous.signal.aborted).toBe(true);
  expect(watch.last().current).toBeUndefined();
  expect(watch.last().masked).toEqual([]);
  await vi.advanceTimersByTimeAsync(500);
  expect(watch.last().current?.panel).toEqual(available);
  watch.stop();
});

it.each(["not_found", "conflict"] as const)(
  "连续 %s 只补查一次，失败保留提示直至手动重试",
  async (code) => {
    const watch = start();
    await vi.advanceTimersByTimeAsync(0);
    watch.read.mockRejectedValue(new ApiFailure(code, "请重新核对"));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(watch.read).toHaveBeenCalledTimes(3);
    expect(watch.last()).toEqual({ masked: [], error: "请重新核对" });
    window.dispatchEvent(new Event("blur"));
    window.dispatchEvent(new Event("focus"));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(watch.read).toHaveBeenCalledTimes(3);
    watch.read.mockResolvedValue(available);
    watch.retry();
    await vi.advanceTimersByTimeAsync(0);
    expect(watch.last().current?.panel).toEqual(available);
    watch.stop();
  },
);

it("缩略图和放大图同时失败只补查一次，坏图反复失败和旧请求晚到都不能触发循环", async () => {
  const watch = start();
  await vi.advanceTimersByTimeAsync(0);
  const first = watch.last().current!;
  watch.imageFailed(first);
  watch.imageFailed(first);
  await vi.advanceTimersByTimeAsync(500);
  const current = watch.last().current!;
  expect(current.signal.aborted).toBe(false);
  watch.imageFailed(first);
  expect(watch.last().current).toBe(current);
  watch.imageFailed(current);
  await vi.advanceTimersByTimeAsync(60000);
  expect(watch.read).toHaveBeenCalledTimes(2);
  expect(watch.last()).toMatchObject({ masked: [], error: expect.stringContaining("二维码") });
  watch.read.mockResolvedValue(available);
  watch.retry();
  await vi.advanceTimersByTimeAsync(0);
  expect(watch.last().current?.panel.state).toBe("available");
  watch.stop();
});

it.each(["not_found", "conflict"] as const)(
  "接口先报 %s，补查询到新凭据但图依然坏，不应再次补查",
  async (code) => {
    const watch = start();
    await vi.advanceTimersByTimeAsync(0);
    const replacement = {
      ...panel,
      items: [{ kind: "wechat" as const, ticket: ticket + "-fresh" }],
    };
    watch.read
      .mockRejectedValueOnce(new ApiFailure(code, "权限变化"))
      .mockResolvedValue(replacement);
    await vi.advanceTimersByTimeAsync(2000);
    const retried = watch.last().current!;
    expect(retried.panel).toEqual(replacement);
    watch.imageFailed(retried);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(watch.read).toHaveBeenCalledTimes(3);
    expect(watch.last()).toMatchObject({ masked: [], error: expect.stringContaining("二维码") });
    watch.stop();
  },
);

it("补查后只有当前凭据的真实图片加载成功，下一次独立的授权变动才可再补查", async () => {
  const watch = start();
  await vi.advanceTimersByTimeAsync(0);
  const previous = watch.last().current!;
  watch.read.mockRejectedValueOnce(new ApiFailure("conflict", "权限变化"));
  await vi.advanceTimersByTimeAsync(2000);
  const current = watch.last().current!;
  watch.imagesLoaded(current);
  watch.read.mockResolvedValue(available);
  watch.imageFailed(current);
  watch.imagesLoaded(previous);
  await vi.advanceTimersByTimeAsync(500);
  expect(watch.last().current?.panel).toEqual(available);
  expect(watch.read).toHaveBeenCalledTimes(4);
  watch.stop();
});

it("旧图片的成功回调不能解除补查限制，重新聚焦和网络恢复也不能重发", async () => {
  const watch = start();
  await vi.advanceTimersByTimeAsync(0);
  const stale = watch.last().current!;
  watch.imageFailed(stale);
  await vi.advanceTimersByTimeAsync(500);
  watch.imagesLoaded(stale);
  watch.imageFailed(watch.last().current!);
  window.dispatchEvent(new Event("focus"));
  window.dispatchEvent(new Event("online"));
  window.dispatchEvent(Object.assign(new Event("storage"), { key: contactChangeSignal }));
  await vi.advanceTimersByTimeAsync(60000);
  expect(watch.read).toHaveBeenCalledTimes(2);
  expect(watch.last().error).toContain("二维码");
  watch.stop();
});

it("首次读取尚未返回时账号变化，旧窗口不能因焦点、联网或联系栏通知重新读取", async () => {
  const watch = start();
  window.dispatchEvent(new Event("jiaoji-account"));
  window.dispatchEvent(new Event("focus"));
  window.dispatchEvent(new Event("online"));
  window.dispatchEvent(Object.assign(new Event("storage"), { key: contactChangeSignal }));
  await vi.advanceTimersByTimeAsync(60000);
  expect(watch.read).toHaveBeenCalledOnce();
  expect(watch.last()).toMatchObject({ masked: [], error: expect.stringContaining("账号") });
  watch.stop();
});

it("图片失效后补查又遇到接口拒绝，共用一次机会，不能交替重发", async () => {
  const watch = start();
  await vi.advanceTimersByTimeAsync(0);
  watch.read.mockRejectedValueOnce(new ApiFailure("not_found", "权限已变化"));
  watch.imageFailed(watch.last().current!);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(watch.read).toHaveBeenCalledTimes(2);
  expect(watch.last()).toEqual({ masked: [], error: "权限已变化" });
  watch.stop();
});

it("补查等待中切后台先取消，切回来只读当前窗口，停止后不能收到旧图的回调", async () => {
  const watch = start();
  await vi.advanceTimersByTimeAsync(0);
  const first = watch.last().current!;
  watch.imageFailed(first);
  Object.assign(document, { hidden: true });
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.advanceTimersByTimeAsync(5000);
  expect(watch.read).toHaveBeenCalledTimes(1);
  Object.assign(document, { hidden: false });
  watch.read.mockResolvedValue(available);
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.advanceTimersByTimeAsync(0);
  expect(watch.last().current?.panel).toEqual(available);
  watch.read.mockRejectedValueOnce(new ApiFailure("conflict", "资料变化"));
  await vi.advanceTimersByTimeAsync(1500);
  watch.stop();
  watch.imageFailed(first);
  await vi.advanceTimersByTimeAsync(5000);
  expect(watch.read).toHaveBeenCalledTimes(3);
  const other = start();
  await vi.advanceTimersByTimeAsync(0);
  other.imageFailed(first);
  expect(other.last().current?.panel).toEqual(panel);
  other.stop();
});

it("补查时切换账号不能接受另一个人的权限，手动重试也必须核同一账号", async () => {
  const watch = start();
  await vi.advanceTimersByTimeAsync(0);
  watch.read
    .mockRejectedValueOnce(new ApiFailure("not_found", "权限已变化"))
    .mockResolvedValue({ ...panel, viewer_id: randomUUID() });
  await vi.advanceTimersByTimeAsync(30000);
  expect(watch.read).toHaveBeenCalledTimes(3);
  expect(watch.last().error).toContain("账号");
  watch.retry();
  await vi.advanceTimersByTimeAsync(30000);
  expect(watch.read).toHaveBeenCalledTimes(4);
  expect(watch.last().current).toBeUndefined();
  watch.stop();
});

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
