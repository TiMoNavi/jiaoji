import { expect, test, vi } from "vitest";
import { refresh } from "../src/refresh";
const change = { id: "synthetic", decision: "accepted" } as const;
const signal = new AbortController().signal;
const snapshot = (status: string) => ({
  incoming: [{ id: change.id, message: null, status, createdAt: "2026-04-12", avatar_url: null }],
  outgoing: [],
  contacts: [],
});

test("同意响应丢失时重读，不再同意一次", async () => {
  const decide = vi.fn(async () => {
    throw Error("未收到响应");
  });
  const list = vi.fn(async () => snapshot("accepted"));
  const result = await refresh({ decide, list }, signal, change);
  expect(result.notice).toContain("已同意");
  expect(list).toHaveBeenCalledOnce();
  expect(decide).toHaveBeenCalledOnce();
});
test("重读到其他浏览器的不同决定，不提前报成功", async () => {
  const result = await refresh(
    { decide: async () => {}, list: async () => snapshot("ignored") },
    signal,
    change,
  );
  expect(result.notice).toBeUndefined();
  expect(result.error).toContain("核对");
  expect(result.data?.incoming[0].status).toBe("ignored");
});
test("重读失败后不保留联系方式，也不默许重发", async () => {
  const result = await refresh(
    {
      decide: async () => {},
      list: async () => {
        throw Error("网络不可用");
      },
    },
    signal,
    change,
  );
  expect(result.data).toBeUndefined();
  expect(result.error).toContain("刷新");
});
