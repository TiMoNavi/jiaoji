import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api, ApiFailure } from "@jiaoji/api-client";
import { matchesPageAccount, useSession } from "../src/lib/session";

const hooks = vi.hoisted(() => ({
  effect: vi.fn(),
  update: vi.fn(),
}));

vi.mock("react", () => ({
  useState: () => [{ state: "loading" }, hooks.update],
  useEffect: hooks.effect,
  useCallback: (callback: unknown) => callback,
  useRef: (current: unknown) => ({ current }),
}));

vi.mock("@jiaoji/api-client", async (load) => ({
  ...(await load<Record<string, unknown>>()),
  api: vi.fn(),
}));

function delayedAccount() {
  let reject!: (error: Error) => void;
  const promise = new Promise<never>((_, fail) => {
    reject = fail;
  });
  return { promise, reject };
}

beforeEach(() => {
  vi.stubGlobal("window", new EventTarget());
});
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it("重复挂载时只有当前会话可以让受邀者跳转登录", async () => {
  const first = delayedAccount();
  const anonymous = new ApiFailure("unauthorized", "请登录");
  vi.mocked(api).mockReturnValueOnce(first.promise).mockRejectedValueOnce(anonymous);
  useSession();
  const mount = hooks.effect.mock.calls[0]![0];
  const unmount = mount();
  unmount();
  const finish = mount();
  await Promise.resolve();
  first.reject(anonymous);
  await Promise.resolve();
  finish();
  expect(hooks.update.mock.calls).toEqual([[{ state: "anonymous" }]]);
});

it("账号更新后，原来的未登录响应不再将用户送回登录页", async () => {
  const first = delayedAccount();
  const account = { id: "paper" };
  const events = { organized: [], joined: [] };
  vi.mocked(api)
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce(account)
    .mockResolvedValueOnce(events);
  const { reload } = useSession();
  const unmount = hooks.effect.mock.calls[0]![0]();
  await reload();
  first.reject(new ApiFailure("unauthorized", "请登录"));
  await Promise.resolve();
  unmount();
  expect(hooks.update.mock.calls).toEqual([[{ state: "signed-in", account, events }]]);
});

it("本人活动读取失败时展示错误，重试成功后恢复本人的列表", async () => {
  const account = { id: "paper" };
  const events = { organized: [], joined: [{ id: "workshop" }] };
  vi.mocked(api)
    .mockResolvedValueOnce(account)
    .mockRejectedValueOnce(new Error("暂时无法读取活动"))
    .mockResolvedValueOnce(account)
    .mockResolvedValueOnce(events);
  const { reload } = useSession();
  await reload();
  await reload();
  expect(hooks.update.mock.calls).toEqual([
    [{ state: "error", message: "暂时无法读取活动" }],
    [{ state: "signed-in", account, events }],
  ]);
});

it("侧栏本人只属于当前浏览器文档，首次登录前或换文档不会沿用上个账号", async () => {
  expect(matchesPageAccount("first")).toBe(false);
  vi.stubGlobal("document", new EventTarget());
  expect(matchesPageAccount("first")).toBe(true);
  const events = { organized: [], joined: [] };
  vi.mocked(api)
    .mockResolvedValueOnce({ id: "first" })
    .mockResolvedValueOnce(events)
    .mockResolvedValueOnce({ id: "second" })
    .mockResolvedValueOnce(events);
  const { reload } = useSession();
  await reload();
  expect(matchesPageAccount("first")).toBe(true);
  expect(matchesPageAccount("second")).toBe(false);
  await reload();
  expect(matchesPageAccount("second")).toBe(false);
  vi.stubGlobal("document", new EventTarget());
  expect(matchesPageAccount("second")).toBe(true);
});
