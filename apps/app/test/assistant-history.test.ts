import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { listThreads, openThread, recordThread } from "@jiaoji/web-kit/lib/threads";
import {
  ask,
  inspectAssistant,
  remember,
  restore,
  verifyAccess,
  type AssistantScope,
} from "../lib/assistant-session";
import { beginProfile, rememberProfileReturn, returnAfterPublish } from "../lib/assistant-return";
import { sendTurn } from "@jiaoji/api-client";
import { readReply, startTurn } from "../lib/assistant-reply";

vi.mock("@jiaoji/feature-discovery/directive-view", () => ({ isPeopleDirective: () => true }));
vi.mock("@jiaoji/feature-profile/directives", () => ({ isProfileDirective: () => false }));
const memory = new Map<string, string>();
const signal = new AbortController().signal;
const scope: AssistantScope = { userId: randomUUID(), eventId: randomUUID(), purpose: "people" };
const access = {
  user_id: scope.userId,
  event_id: scope.eventId,
  module: scope.purpose,
  reviewable: true,
};
const id = randomUUID();
const request = vi.fn();
const event = { id: scope.eventId, status: "published", role: "member", state: "active" };
const signed = { id: scope.userId };
const visible = { ...signed, profile_published_at: new Date().toISOString() };
const events = { organized: [], joined: [event] };

it("恢复时不重弹，发送后只有本轮最后一个详情能自动打开一次", async () => {
  const open =
    "event: ui.directive\ndata: " +
    JSON.stringify({ tool: "ui.open_person", args: { person: { id } } }) +
    "\n\n";
  const reply = (count: number) =>
    new Response(open.repeat(count) + "event: message.done\ndata: {}\n\n", {
      headers: { "Content-Type": "text/event-stream" },
    });
  const empty = { conversationId: id, entries: [], round: 0 };
  const old = await readReply("people", reply(2), empty, signal);
  expect(old.entries.every((item) => !("claimOpen" in item))).toBe(true);
  const pending = startTurn(old, "查看");
  const fresh = await readReply("people", reply(2), old, signal, "查看");
  expect(pending.entries.at(-1)).toMatchObject({ kind: "me", text: "查看" });
  expect(fresh.entries.slice(0, pending.entries.length)).toEqual(pending.entries);
  expect(new Set(fresh.entries.map((item) => item.id)).size).toBe(fresh.entries.length);
  const dialogs = fresh.entries.filter((item) => item.kind === "ui");
  expect(dialogs.map((item) => item.claimOpen?.())).toEqual([
    undefined,
    undefined,
    undefined,
    true,
  ]);
  expect(dialogs.at(-1)?.claimOpen?.()).toBe(false);
  const next = await readReply("people", reply(0), fresh, signal, "继续");
  expect(next.entries.some((item) => item.kind === "ui" && item.claimOpen)).toBe(false);
});

beforeEach(() => {
  memory.clear();
  request.mockReset();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => memory.set(key, value),
    removeItem: (key: string) => memory.delete(key),
  });
  vi.stubGlobal("sessionStorage", localStorage);
  vi.stubGlobal("window", { dispatchEvent: vi.fn() });
  vi.stubGlobal("fetch", request);
});
afterEach(() => vi.unstubAllGlobals());

it("旧找人标题、正文和当前副本都不可读，保留本人其他模块与别人的数据", () => {
  const owner = scope.userId;
  const item = { id, module: "people" as const, title: "旧人名字", updatedAt: 3 };
  const safe = { ...item, id: "personal", module: "profile" as const, title: "画册" };
  const saved = { conversationId: id, entries: [{ kind: "ai", text: "旧人名字" }], round: 1 };
  const legacy = JSON.stringify(saved);
  memory.set("jiaoji-agent:people:" + owner, legacy);
  memory.set("jiaoji-agent-thread:" + id, legacy);
  memory.set("jiaoji-agent-history:" + owner, JSON.stringify([item, safe]));
  memory.set("jiaoji-agent-thread:personal", "profile");
  memory.set("jiaoji-agent:people:other", "other");
  expect(listThreads(owner)).toEqual([safe]);
  expect(openThread(owner, item)).toBe(false);
  recordThread(owner, "people", saved);
  expect([...memory.values()].join()).not.toContain("旧人名字");
  expect(memory.get("jiaoji-agent-thread:personal")).toBe("profile");
  expect(memory.get("jiaoji-agent:people:other")).toBe("other");
  expect(request).not.toHaveBeenCalled();
});

it("本人未发布或只有草稿时禁用找人，普通活动问答独立可用", async () => {
  request.mockImplementation((url: string) =>
    Promise.resolve(Response.json(url === "/api/events" ? events : signed)),
  );
  expect((await inspectAssistant("people", signal)).state).toBe("locked");
  expect((await inspectAssistant("activity", signal)).state).toBe("ready");
  expect(request.mock.calls.every(([url]) => !url.includes("/turns"))).toBe(true);
  await sendTurn(id, "日程是什么", "activity", signal);
  expect(JSON.parse(request.mock.calls.at(-1)?.[1].body)).toEqual({
    text: "日程是什么",
    module: "activity",
  });
});

it("发布者也必须仍在场，成员查询漏答或移出不放行", async () => {
  request.mockImplementation((url: string) =>
    Promise.resolve(Response.json(url === "/api/events" ? events : visible)),
  );
  expect((await inspectAssistant("people", signal)).state).toBe("ready");
  request.mockImplementation((url: string) =>
    Promise.resolve(
      Response.json(
        url === "/api/events" ? { ...events, joined: [{ ...event, state: "removed" }] } : visible,
      ),
    ),
  );
  expect((await inspectAssistant("people", signal)).state).toBe("missing");
});

it.each([
  { user_id: randomUUID() },
  { event_id: randomUUID() },
  { module: "activity" },
  { reviewable: false },
])("不恢复错账号、错场、错入口或失权的旧流 %j", async (mismatch) => {
  remember(scope, id);
  request.mockResolvedValueOnce(Response.json({ ...access, ...mismatch }));
  await expect(restore(scope, signal)).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(1);
  expect(request.mock.calls[0]?.[0]).toBe("/api/conversations/" + id + "/access");
  expect(request.mock.calls[0]?.[1].cache).toBe("no-store");
});

function stream(delta: string) {
  const data = JSON.stringify({ message_id: "turn", delta });
  return new Response(
    "event: message.delta\ndata: " + data + "\n\nevent: message.done\ndata: {}\n\n",
    {
      headers: { "Content-Type": "text/event-stream" },
    },
  );
}

it("只存本场本入口的编号，恢复时仅使用核验后的服务端回复", async () => {
  remember(scope, id);
  for (const other of [
    { ...scope, userId: randomUUID() },
    { ...scope, eventId: randomUUID() },
    { ...scope, purpose: "activity" as const },
  ]) {
    expect((await restore(other, signal)).entries).toEqual([]);
  }
  expect(request).not.toHaveBeenCalled();
  request
    .mockResolvedValueOnce(Response.json(access))
    .mockResolvedValueOnce(stream("可见的回复"))
    .mockResolvedValueOnce(Response.json(access));
  expect((await restore(scope, signal)).entries).toMatchObject([
    { kind: "ai", text: "可见的回复" },
  ]);
  expect([...memory.values()]).toEqual([id]);
});

it("候选在读流期间失效，已收的文字也不能渲染", async () => {
  remember(scope, id);
  request
    .mockResolvedValueOnce(Response.json(access))
    .mockResolvedValueOnce(stream("不再可读"))
    .mockResolvedValueOnce(new Response(null, { status: 403 }));
  await expect(restore(scope, signal)).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(3);
});

it("断网时核验失败，不改用本机历史", async () => {
  request.mockRejectedValue(new Error("offline"));
  await expect(verifyAccess(scope, id, signal)).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(1);
});

function history() {
  return {
    conversationId: id,
    round: 1,
    entries: [{ id: 1, kind: "ai" as const, messageId: "old", text: "旧消息" }],
  };
}

it.each([undefined, null])("发送前发现画像撤回或只有快填时不请求模型 %s", async (publication) => {
  request
    .mockResolvedValueOnce(Response.json({ ...signed, profile_published_at: publication }))
    .mockResolvedValueOnce(Response.json(events));
  await expect(ask(scope, history(), "继续", signal)).rejects.toThrow();
  expect(request.mock.calls.map(([url]) => url)).toEqual(["/api/me", "/api/events"]);
});

it("已发布但旧候选或助手能力已失效时不再提问", async () => {
  request
    .mockResolvedValueOnce(Response.json(visible))
    .mockResolvedValueOnce(Response.json(events))
    .mockResolvedValueOnce(new Response(null, { status: 403 }));
  await expect(ask(scope, history(), "继续", signal)).rejects.toThrow();
  expect(request.mock.calls.map(([url]) => url)).toEqual([
    "/api/me",
    "/api/events",
    "/api/conversations/" + id + "/access",
  ]);
});

it.each(["", 'event: run.error\ndata: {"code":"forbidden"}\n\n'])(
  "回看断在半句或被拒绝后不留半句",
  async (tail) => {
    remember(scope, id);
    const interrupted = new Response(
      'event: message.delta\ndata: {"message_id":"msg","delta":"半句"}\n\n' + tail,
      {
        headers: { "Content-Type": "text/event-stream" },
      },
    );
    request
      .mockResolvedValueOnce(Response.json(access))
      .mockResolvedValueOnce(interrupted)
      .mockResolvedValueOnce(Response.json(access));
    await expect(restore(scope, signal)).rejects.toThrow();
  },
);

it("空的授权历史仅回到新对话，不继续已经过期的编号", async () => {
  remember(scope, id);
  const empty = new Response("", { headers: { "Content-Type": "text/event-stream" } });
  request
    .mockResolvedValueOnce(Response.json(access))
    .mockResolvedValueOnce(empty)
    .mockResolvedValueOnce(Response.json(access));
  const restored = await restore(scope, signal);
  expect(restored.conversationId).not.toBe(id);
  expect(restored.entries).toEqual([]);
});

it("普通问答不展示人物指令，完成后按该入口复验", async () => {
  const body =
    'event: ui.directive\ndata: {"tool":"ui.show_people","args":{"people":[]}}\n\nevent: message.delta\ndata: {"message_id":"msg","delta":"普通回答"}\n\nevent: message.done\ndata: {}\n\n';
  const reply = new Response(body, { headers: { "Content-Type": "text/event-stream" } });
  request
    .mockResolvedValueOnce(Response.json(signed))
    .mockResolvedValueOnce(Response.json(events))
    .mockResolvedValueOnce(reply)
    .mockResolvedValueOnce(Response.json({ ...access, module: "activity" }));
  const next = await ask(
    { ...scope, purpose: "activity" },
    { conversationId: id, entries: [], round: 0 },
    "问日程",
    signal,
  );
  expect(next.entries.map((entry) => entry.kind)).toEqual(["me", "ai"]);
  expect(request.mock.calls[2][0]).toBe("/api/conversations/" + id + "/turns");
  expect(JSON.parse(request.mock.calls[2][1].body)).toEqual({
    text: "问日程",
    module: "activity",
    event_id: scope.eventId,
  });
});

it("首轮把核对过的场次带给服务端，提交时已换场则拒绝并且不存对话号", async () => {
  request
    .mockResolvedValueOnce(Response.json(visible))
    .mockResolvedValueOnce(Response.json(events))
    .mockResolvedValueOnce(new Response(null, { status: 403 }));
  await expect(
    ask(scope, { conversationId: id, entries: [], round: 0 }, "想找人", signal),
  ).rejects.toThrow();
  expect(JSON.parse(request.mock.calls[2][1].body)).toEqual({
    text: "想找人",
    module: "people",
    event_id: scope.eventId,
  });
  expect(request).toHaveBeenCalledTimes(3);
  expect([...memory.values()]).not.toContain(id);
});

it("发布后只返回本人仍在的原场，返回凭据用过即失效", async () => {
  beginProfile(scope);
  request
    .mockResolvedValueOnce(Response.json(visible))
    .mockResolvedValueOnce(Response.json(events));
  expect(await returnAfterPublish(scope.userId)).toBe("/find?event=" + scope.eventId);
  expect(await returnAfterPublish(scope.userId)).toBe("/events");
  expect(request).toHaveBeenCalledTimes(2);
});

it("发布前已换号不核对别人的待返回活动", async () => {
  beginProfile(scope);
  expect(await returnAfterPublish(randomUUID())).toBe("/events");
  expect(request).not.toHaveBeenCalled();
});

it.each([{ id: randomUUID() }, { state: "removed" }, { ends_at: "2020-01-01T00:00:00Z" }])(
  "在画像页换场、失去身份或活动结束后回活动列表",
  async (patch) => {
    beginProfile(scope);
    request
      .mockResolvedValueOnce(Response.json(visible))
      .mockResolvedValueOnce(Response.json({ ...events, joined: [{ ...event, ...patch }] }));
    expect(await returnAfterPublish(scope.userId)).toBe("/events");
  },
);

it("原场指定链接不改用新场，也不能打开找人", async () => {
  request
    .mockResolvedValueOnce(Response.json(visible))
    .mockResolvedValueOnce(Response.json(events));
  expect((await inspectAssistant("people", signal, randomUUID())).state).toBe("missing");
});

function fromFind(suffix: string, options: Record<string, unknown> = {}) {
  vi.stubGlobal("window", {
    dispatchEvent: vi.fn(),
    location: {
      pathname: "/chat",
      search: `?from=find&event=${scope.eventId}&via=${suffix}&needs=本人需要原文`,
    },
  });
  rememberProfileReturn(scope.userId, scope.eventId);
  expect([...memory.values()].join("")).not.toContain("本人需要原文");
  const selected = { ...event, code: "MAP234" };
  const other = { ...selected, id: randomUUID(), code: "BRD567" };
  request
    .mockResolvedValueOnce(Response.json(visible))
    .mockResolvedValueOnce(Response.json({ ...events, joined: [other, selected] }))
    .mockResolvedValueOnce(
      Response.json({
        event_id: scope.eventId,
        profile: { state: "published" },
        recommend: { state: "available", via: "discover" },
        assistants: { people: true },
        slots: [{ kind: "team", status: "available" }],
        ...options,
      }),
    );
}

it("本人发布后回原场并原样恢复队伍和缺口编号，不去列表第一场", async () => {
  const params = `team&activity=${randomUUID()}&team=${randomUUID()}&gap=2`;
  fromFind(params);
  expect(await returnAfterPublish(scope.userId)).toBe(
    `/discover?event=${scope.eventId}&via=${params}`,
  );
  expect(await returnAfterPublish(scope.userId)).toBe("/events");
});

it.each([
  [
    "discover&direction=interest&kind=team",
    `/discover?event=${scope.eventId}&via=discover&direction=interest&kind=team`,
  ],
  ["talk", `/find?event=${scope.eventId}`],
])("恢复已发布的原入口 %s", async (via, path) => {
  fromFind(via);
  expect(await returnAfterPublish(scope.userId)).toBe(path);
  expect(request.mock.calls.at(-1)?.[0]).toBe(`/api/events/${scope.eventId}/home`);
});

it("本场收起画像入口时恢复有权限的推荐", async () => {
  fromFind("discover", { entrances: { profile: false }, profile: { state: "unavailable" } });
  const path = await returnAfterPublish(scope.userId);
  expect(path).toBe(`/discover?event=${scope.eventId}&via=discover`);
});
it("活动后回本人仍可查看的推荐记录，保留原场，不打开交换收件箱", async () => {
  fromFind("history", { ended: true, recommend: { state: "history", via: "history" } });
  expect(await returnAfterPublish(scope.userId)).toBe(
    `/discover?event=${scope.eventId}&via=history`,
  );
});

it.each([
  ["history", { recommend: { state: "available", via: "discover" } }],
  ["team", { slots: [{ kind: "team", status: "closed" }] }],
  ["talk", { assistants: { people: false } }],
  ["discover", { ended: true }],
  ["discover", { profile: { state: "draft" } }],
  ["discover", { entrances: { people: false } }],
  [`team&activity=${randomUUID()}&team=${randomUUID()}`, { entrances: { people: true } }],
] as const)("权限变动则回原活动 %s", async (via, patch) => {
  fromFind(via, patch);
  expect(await returnAfterPublish(scope.userId)).toBe("/e/MAP234");
});

it("回跳记录换人、跨场或过期不恢复", async () => {
  fromFind("discover", { event_id: randomUUID() });
  expect(await returnAfterPublish(scope.userId)).toBe("/events");
  fromFind("talk");
  request.mockClear();
  expect(await returnAfterPublish(randomUUID())).toBe("/events");
  expect(request).not.toHaveBeenCalled();
});
