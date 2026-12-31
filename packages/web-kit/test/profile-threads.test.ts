import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  canReviewProfile,
  currentKey,
  deleteThread,
  listThreads,
  MODULE_PATH,
  openThread,
  recordThread,
  scopedHistory,
} from "../src/lib/threads";

const owner = "9ea8706c-3305-4644-be2f-3f0c3229bf9e";
const first = "f795e80e-cec5-4d56-b079-efe20131d861";
const second = "50b6433d-d49c-4b78-8613-b196f53a97a3";
const other = "62f27b4c-5a1d-4175-b095-e1f996a5b077";
const signal = new AbortController().signal;
const storage = new Map<string, string>();
const requestMock = vi.fn();
const permission = { user_id: owner, event_id: first, module: "profile", reviewable: true };

function entry(conversationId: string, text: string) {
  return { conversationId, entries: [{ kind: "me", text }], round: 1 };
}
beforeEach(() => {
  storage.clear();
  requestMock.mockReset();
  vi.stubGlobal("fetch", requestMock);
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  vi.stubGlobal("window", { dispatchEvent: vi.fn() });
  vi.stubGlobal("sessionStorage", localStorage);
});
afterEach(() => vi.unstubAllGlobals());

it("通用访谈只能续接明确没有活动的旧对话，拒绝缺字段、错场、换号和撤销", async () => {
  const verify = (eventId?: string) => canReviewProfile(owner, "record", eventId, signal);
  requestMock.mockResolvedValueOnce(Response.json({ ...permission, event_id: null }));
  expect(await verify()).toBe(true);
  for (const denied of [
    { event_id: undefined },
    { user_id: other },
    { event_id: second },
    { module: "event" },
    { reviewable: false },
  ]) {
    requestMock.mockResolvedValueOnce(Response.json({ ...permission, ...denied }));
    expect(await verify(first)).toBe(false);
  }
  requestMock.mockResolvedValueOnce(Response.json(permission));
  expect(await verify()).toBe(false);
  expect(requestMock.mock.calls[0]?.[0]).toBe("/api/conversations/record/access");
  expect(requestMock.mock.calls[0]?.[1].cache).toBe("no-store");
});

it("侧栏不向别场和别的账号暴露标题，办活动保留旧键且不需要画像授权", async () => {
  recordThread(owner, "profile", entry("old", "通用"));
  recordThread(owner, "profile", entry("a", "本次补充"), first);
  recordThread(owner, "profile", entry("b", "另一场"), second);
  recordThread(other, "profile", entry("c", "其他账号"), first);
  recordThread(owner, "event", entry("host", "办活动"), first);
  expect(currentKey("event", owner, first)).toBe("jiaoji-agent:event:" + owner);
  expect(currentKey("profile", owner)).toBe("jiaoji-agent:profile:" + owner);
  requestMock.mockResolvedValueOnce(Response.json(permission));
  const visible = await scopedHistory(owner, first, 3, signal);
  expect(visible.history.map((row) => row.title)).toEqual(["办活动", "本次补充"]);
  expect(requestMock).toHaveBeenCalledOnce();
  requestMock.mockRejectedValueOnce(new Error("不可用"));
  expect((await scopedHistory(owner, first, 3, signal)).history.map((row) => row.id)).toEqual([
    "host",
  ]);
});

it("从侧栏打开旧的办活动记录进入原对话，保留原账号和会话", () => {
  const old = entry("host", "继续办活动");
  recordThread(owner, "event", old);
  const meta = listThreads(owner)[0]!;
  expect(openThread(owner, meta)).toBe(true);
  expect(MODULE_PATH[meta.module]).toBe("/organizer/new/chat");
  expect(JSON.parse(storage.get(currentKey("event", owner))!)).toEqual(old);
});

it("切场不改绑旧记录，删除当前场不清空其他场的正文和当前记录", () => {
  requestMock.mockResolvedValue(new Response(null, { status: 204 }));
  recordThread(owner, "profile", entry("a", "画图"), first);
  recordThread(owner, "profile", entry("b", "做模型"), second);
  const a = listThreads(owner, first)[0]!;
  const b = listThreads(owner, second)[0]!;
  expect(openThread(owner, { ...a, eventId: second })).toBe(false);
  expect(openThread(other, a)).toBe(false);
  expect(openThread(owner, a)).toBe(true);
  expect(storage.get("jiaoji-interview-step:" + owner + ":" + first)).toBe("chat");
  expect(storage.has("jiaoji-interview-step:" + owner + ":" + second)).toBe(false);
  expect(openThread(owner, b)).toBe(true);
  deleteThread(owner, a.id, first);
  expect(listThreads(owner, first)).toHaveLength(0);
  expect(storage.get(currentKey("profile", owner, first))).toBeUndefined();
  expect(storage.get(currentKey("profile", owner, second))).toContain("做模型");
  expect(openThread(owner, b)).toBe(true);
  expect(requestMock.mock.calls[0]?.[0]).toBe("/api/conversations/a");
});
