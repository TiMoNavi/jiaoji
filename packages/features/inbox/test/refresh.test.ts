import { afterEach, expect, test, vi } from "vitest";
import { refresh } from "../src/refresh";
const id = "e26371e9-56b7-453d-b232-7164f923e657";
const change = { id, decision: "accepted" } as const;
const signal = new AbortController().signal;
const snapshot = (status: string) => ({
  incoming: [{ id: change.id, message: null, status, createdAt: "2026-04-12", avatar_url: null }],
  outgoing: [],
  contacts: [],
});
afterEach(() => vi.unstubAllGlobals());

const peer = "1e57baeb-ff74-405e-a750-35545cbc1ea9";
const disconnect = { id, action: "disconnect", peer } as const;
const friend = { grant_id: id, user_id: peer, name: "虚构同学", channels: [] };
const connected = { incoming: [], outgoing: [], contacts: [friend] };
const removed = { incoming: [], outgoing: [], contacts: [] };

test("解除前核对同一人和授权，解除后双方关系消失才报成功", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", request);
  const list = vi.fn().mockResolvedValueOnce(connected).mockResolvedValueOnce(removed);
  const result = await refresh({ list, decide: vi.fn() }, signal, disconnect);
  expect(result.notice).toContain("已解除好友");
  expect(request).toHaveBeenCalledExactlyOnceWith(
    "/api/contacts/friends/" + id,
    expect.objectContaining({ method: "DELETE", cache: "no-store" }),
  );
  expect(list).toHaveBeenCalledTimes(2);
});
test("错人、重复授权、无权限均不解除，仍在好友名单中不提前报成功", async () => {
  for (const contacts of [[], [friend, friend], [{ ...friend, user_id: id }], [friend]]) {
    const list = vi
      .fn()
      .mockResolvedValueOnce({ ...connected, contacts })
      .mockResolvedValueOnce(connected);
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", request);
    const result = await refresh({ list, decide: vi.fn() }, signal, disconnect);
    expect(result.notice).toBeUndefined();
    expect(result.error).toContain("核对");
    expect(request).toHaveBeenCalledTimes(contacts.length === 1 && contacts[0] === friend ? 1 : 0);
  }
});

function patches(status: string) {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ id, status }));
  vi.stubGlobal("fetch", request);
  return request;
}

test("先放着只发一次 defer，不写忽略，保留稍后同意入口", async () => {
  const request = patches("pending");
  const actions = { list: async () => snapshot("pending"), decide: vi.fn() };
  const result = await refresh(actions, signal, { id, action: "defer" });
  expect(result).toMatchObject({ deferred: id, data: snapshot("pending") });
  expect(result.notice).toContain("不会收到提醒");
  expect(actions.decide).not.toHaveBeenCalled();
  expect(request).toHaveBeenCalledOnce();
  expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toEqual({ action: "defer" });
});
test("先放着回执错误或请求已被撤回，不提前报成功", async () => {
  for (const status of ["pending", "revoked"]) {
    patches(status === "revoked" ? "pending" : "ignored");
    const result = await refresh({ decide: vi.fn(), list: async () => snapshot(status) }, signal, {
      id,
      action: "defer",
    });
    expect(result.error).toContain("核对");
    expect(result.notice).toBeUndefined();
  }
});
test("补留言的响应丢失只重读一次，结果必须是本人补的原文", async () => {
  const message = "一起画路线图";
  for (const reply of [message, "另一句话", null]) {
    const request = vi.fn<typeof fetch>().mockRejectedValueOnce(Error("网络断开"));
    vi.stubGlobal("fetch", request);
    const outgoing = [{ ...snapshot("pending").incoming[0], message: reply, supplemented: true }];
    const actions = {
      decide: vi.fn(),
      list: vi.fn(async () => ({ incoming: [], outgoing, contacts: [] })),
    };
    const result = await refresh(actions, signal, { id, action: "append", message });
    expect(!!result.notice).toBe(message === reply);
    expect(request).toHaveBeenCalledOnce();
    expect(actions.list).toHaveBeenCalledOnce();
  }
});
test("撤回必须收到回执且不再待处理，碰到同时同意需核对", async () => {
  for (const status of ["pending", "accepted", null]) {
    const request = patches("revoked");
    const outgoing = status ? snapshot(status).incoming : [];
    const actions = {
      decide: vi.fn(),
      list: async () => ({ incoming: [], outgoing, contacts: [] }),
    };
    const result = await refresh(actions, signal, { id, action: "withdraw" });
    expect(!!result.notice).toBe(!status);
    expect(request).toHaveBeenCalledOnce();
    expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toEqual({ action: "withdraw" });
  }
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

test("已留言的申请只补一次，按原理由及补句完整核对", async () => {
  const original = "想请你看看我们的路线规划";
  const message = "也带了两张草图";
  const combined = original + "\n" + message;
  for (const [value, supplemented] of [
    [combined, true],
    [combined, false],
    [message, true],
    [original, true],
  ] as const) {
    const request = patches("pending");
    const outgoing = [{ ...snapshot("pending").incoming[0], message: value, supplemented }];
    const actions = {
      decide: vi.fn(),
      list: async () => ({ incoming: [], outgoing, contacts: [] }),
    };
    const result = await refresh(actions, signal, { id, action: "append", message, original });
    expect(Boolean(result.notice)).toBe(value === combined && supplemented);
    expect(request).toHaveBeenCalledOnce();
    expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toEqual({
      action: "append",
      message,
    });
  }
});
