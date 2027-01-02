import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ask, remember, type AssistantScope } from "../lib/assistant-session";
import { openAssistant } from "../lib/assistant-thread";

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

function prepareHome(published: boolean, activity = true) {
  request
    .mockResolvedValueOnce(Response.json(signed))
    .mockResolvedValueOnce(Response.json(events))
    .mockResolvedValueOnce(
      Response.json({
        event_id: scope.eventId,
        ended: false,
        slots: [],
        phases: [],
        assistants: { people: published, activity, people_enabled: true },
        profile: { state: published ? "published" : "draft" },
        recommend: { state: published ? "available" : "locked" },
      }),
    );
}

function round(content: string, prior = false) {
  request
    .mockResolvedValueOnce(Response.json(visible))
    .mockResolvedValueOnce(Response.json(events));
  if (prior) request.mockResolvedValueOnce(Response.json(access));
  const body = content + "\n\nevent: message.done\ndata: {}\n\n";
  request
    .mockResolvedValueOnce(new Response(body, { headers: { "Content-Type": "text/event-stream" } }))
    .mockResolvedValueOnce(Response.json(access));
}

it("同场日程、找人和图表延续同一段活动助手对话，本地不保存人物或图表资料", async () => {
  prepareHome(true);
  const page = await openAssistant(new AbortController(), scope.eventId);
  if (page.state !== "ready") throw new Error("活动助手未打开");
  expect(page.scope).toEqual(scope);
  const conversation_id = page.thread.conversationId;
  round('event: message.delta\ndata: {"message_id":"msg","delta":"下午两点集合"}');
  const first = await ask(page.scope, page.thread, "日程是什么", signal);
  const person_id = randomUUID();
  const people = [{ id: person_id, name: "纸桥成员" }];
  round(
    "event: ui.directive\ndata: " + JSON.stringify({ tool: "ui.show_people", args: { people } }),
    true,
  );
  const second = await ask(page.scope, first, "找个懂协调的伙伴", signal);
  const args = { kind: "pair", person_id, event_id: scope.eventId, conversation_id };
  round("event: ui.directive\ndata: " + JSON.stringify({ tool: "ui.show_skills", args }), true);
  const third = await ask(page.scope, second, "我和第一位有哪些互补的地方", signal);
  expect(third.entries.map((entry) => entry.kind)).toEqual(["me", "ai", "me", "ui", "me", "ui"]);
  const requests = request.mock.calls.filter(([url]) => url.endsWith("/turns"));
  expect(requests).toHaveLength(3);
  for (const [url, init] of requests) {
    expect(url).toBe("/api/conversations/" + conversation_id + "/turns");
    expect(JSON.parse(init.body)).toMatchObject({ module: "people", event_id: scope.eventId });
  }
  expect([...memory.values()].join()).not.toMatch(/纸桥成员|show_skills|下午两点|互补/u);
});

it("撤下画像后仍能进同一活动问安排，不恢复之前的找人内容", async () => {
  remember(scope, id);
  prepareHome(false);
  const page = await openAssistant(new AbortController(), scope.eventId);
  expect(page).toMatchObject({
    state: "ready",
    scope: { ...scope, purpose: "activity" },
    thread: { entries: [] },
  });
  expect(request).toHaveBeenCalledTimes(3);
});

it.each(["暂时无法确认推荐设置，请稍后再试。", "暂时无法确认本场成员，稍后可以再试。"])(
  "已发布但星球提示%s时，用同场受限会话问日程，忽略所有人物图表",
  async (reason) => {
    remember(scope, id);
    prepareHome(true);
    const page = await openAssistant(new AbortController(), undefined, { scope, reason });
    if (page.state !== "ready") throw new Error("活动问答未打开");
    expect(page.scope).toEqual({ ...scope, purpose: "activity" });
    expect(page.rosterError).toBe(reason);
    expect(page.thread.conversationId).not.toBe(id);
    expect(request).toHaveBeenCalledTimes(3);
    const body =
      'event: ui.directive\ndata: {"tool":"ui.show_skills","args":{"kind":"event"}}\n\n' +
      'event: message.delta\ndata: {"message_id":"msg","delta":"下午两点集合"}\n\n' +
      "event: message.done\ndata: {}\n\n";
    request
      .mockResolvedValueOnce(Response.json(signed))
      .mockResolvedValueOnce(Response.json(events))
      .mockResolvedValueOnce(
        new Response(body, { headers: { "Content-Type": "text/event-stream" } }),
      )
      .mockResolvedValueOnce(Response.json({ ...access, module: "activity" }));
    const result = await ask(page.scope, page.thread, "下一场几点？", signal);
    expect(result.entries.map((entry) => entry.kind)).toEqual(["me", "ai"]);
    expect(JSON.parse(request.mock.calls[5]![1].body)).toMatchObject({
      module: "activity",
      event_id: scope.eventId,
    });
  },
);

it("名单失败不绕过活动助手开关，也不切换到其他人在用的账号", async () => {
  prepareHome(true, false);
  const attempt = () =>
    openAssistant(new AbortController(), scope.eventId, { scope, reason: "名单暂时无法核对" });
  expect((await attempt()).state).toBe("unavailable");
  request
    .mockResolvedValueOnce(Response.json({ id: randomUUID() }))
    .mockResolvedValueOnce(Response.json(events));
  expect((await attempt()).state).toBe("unavailable");
  expect(request).toHaveBeenCalledTimes(5);
});
