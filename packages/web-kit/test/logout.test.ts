import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { eventDraftKey, LOGOUT_SIGNAL, logout, useLogout } from "../src/lib/session";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useSyncExternalStore: (_subscribe: unknown, read: () => unknown) => read(),
}));

const assign = vi.fn();
const request = vi.fn<typeof fetch>();
const success = () => new Response(null, { status: 204 });

beforeEach(() => {
  vi.stubGlobal("window", { location: { assign } });
  vi.stubGlobal("fetch", request);
});
afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

it("请求被拒绝时保留页面，错误文案不包含服务器数据，可关闭再试", async () => {
  request.mockResolvedValueOnce(
    Response.json({ error: { message: "虚构内部诊断" } }, { status: 403 }),
  );
  await logout();
  expect(assign).not.toHaveBeenCalled();
  expect(useLogout().error).toContain("未能确认退出");
  expect(useLogout().error).not.toContain("虚构内部诊断");
  useLogout().dismiss();
  expect(useLogout().error).toBe("");
  expect(request).toHaveBeenCalledTimes(1);
});

it("未拿到约定的 204 时，即使意外返回 HTML 或空 JSON 也不能显示已退出", async () => {
  for (const reply of [
    new Response("<p>示例</p>"),
    Response.json(null),
    Response.json({ ok: true }),
  ]) {
    request.mockResolvedValueOnce(reply);
    await logout();
    expect(assign).not.toHaveBeenCalled();
    expect(useLogout().error).toContain("未能确认退出");
    useLogout().dismiss();
  }
});

it("一次点击只发一次退出，请求未结束时换到另一个入口也不重发", async () => {
  let reply!: (response: Response) => void;
  request.mockReturnValueOnce(
    new Promise((resolve) => {
      reply = resolve;
    }),
  );
  const first = logout();
  const second = logout("/events");
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith(
    "/api/auth/logout",
    expect.objectContaining({
      method: "POST",
      signal: expect.any(AbortSignal),
      cache: "no-store",
    }),
  );
  expect(useLogout().pending).toBe(true);
  reply(success());
  await Promise.all([first, second]);
  expect(assign.mock.calls).toEqual([["/"]]);
  expect(useLogout().pending).toBe(false);
});

it("断网后由本人主动重试，兼容活动页仍回我的活动", async () => {
  request.mockRejectedValueOnce(new Error("离线")).mockResolvedValueOnce(success());
  await logout("/events");
  expect(assign).not.toHaveBeenCalled();
  expect(useLogout().pending).toBe(false);
  expect(useLogout().error).toContain("网络");
  expect(request).toHaveBeenCalledTimes(1);
  await useLogout().retry();
  expect(request).toHaveBeenCalledTimes(2);
  expect(assign.mock.calls).toEqual([["/events"]]);
  expect(useLogout().error).toBe("");
});

it("等待超时会中止请求并恢复重试，迟到的成功响应也不会跳转", async () => {
  vi.useFakeTimers();
  let reply!: (response: Response) => void;
  request.mockReturnValueOnce(
    new Promise((resolve) => {
      reply = resolve;
    }),
  );
  const task = logout();
  const signal = request.mock.calls[0]![1]?.signal;
  expect(signal?.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(15_000);
  await task;
  expect(signal?.aborted).toBe(true);
  expect(useLogout().pending).toBe(false);
  expect(useLogout().error).toContain("超时");
  expect(request).toHaveBeenCalledTimes(1);
  reply(success());
  await Promise.resolve();
  expect(assign).not.toHaveBeenCalled();
  useLogout().dismiss();
  expect(vi.getTimerCount()).toBe(0);
});

it("仅确认退出后才通知其他窗口，存储里只有时间戳", async () => {
  const setItem = vi.fn();
  vi.stubGlobal("window", { location: { assign }, localStorage: { setItem } });
  request.mockResolvedValueOnce(Response.json({ ok: true })).mockResolvedValueOnce(success());
  await logout();
  expect(setItem).not.toHaveBeenCalled();
  await useLogout().retry();
  expect(setItem).toHaveBeenCalledOnce();
  expect(setItem).toHaveBeenCalledWith(LOGOUT_SIGNAL, expect.stringMatching(/^\d+$/));
  expect(assign).toHaveBeenCalledWith("/");
});

it("本地存储被禁用也能完成已确认的退出", async () => {
  vi.stubGlobal("window", {
    location: { assign },
    get localStorage() {
      throw Error("存储不可用");
    },
  });
  request.mockResolvedValueOnce(success());
  await logout("/events");
  expect(assign).toHaveBeenCalledWith("/events");
  expect(useLogout().error).toBe("");
});

it("确认退出时清掉本标签页的名单暂存，失败时保留，其他功能的记录不动", async () => {
  const keys = new Set([eventDraftKey("first"), "unrelated", eventDraftKey("second")]);
  vi.stubGlobal("sessionStorage", {
    get length() {
      return keys.size;
    },
    key: (index: number) => [...keys][index],
    removeItem: (key: string) => keys.delete(key),
  });
  request.mockResolvedValueOnce(Response.json({ ok: true })).mockResolvedValueOnce(success());
  await logout();
  expect(keys.size).toBe(3);
  await useLogout().retry();
  expect([...keys]).toEqual(["unrelated"]);
  expect(assign).toHaveBeenCalledWith("/");
});
