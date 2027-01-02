import { randomUUID } from "node:crypto";
import type { ResolvedAssistant, SseEvent } from "@jiaoji/schema";
import { expect, it, vi } from "vitest";
import { runTurn, type TurnRuntime } from "../src/turn";

const person = { id: randomUUID(), name: "新叶", tagline: "", tags: [] };
const data = { directive_id: "card", tool: "ui.show_people", args: { people: [person] } };
const event = JSON.stringify({ type: "ui.directive", data });
const runId = randomUUID();
const head = "下午两点在大堂集合。";
const extra = "可在本场日程里查看活动详情".repeat(9);

function channel() {
  const content: string[] = [];
  const events: SseEvent[] = [];
  const store = { begin: async () => ({ seq: 3, context: [] }), finish: vi.fn() };
  const redis = {
    get: async () => runId,
    del: vi.fn(async () => 1),
    xRange: vi.fn(async () => [{ id: "1-0", message: { event } }]),
    eval: async (_code: string, query: { arguments: string[] }) => {
      const raw = query.arguments[0]!;
      if (raw.startsWith("{")) events.push(JSON.parse(raw));
      return 1;
    },
  };
  const callAgent = vi.fn(async function* (
    _id: string,
    _run: string,
    messages: { content: string }[],
  ) {
    content.push(...messages.map((item) => item.content));
    yield { text: head };
    yield { text: extra };
  });
  const runtime = {
    store,
    redis,
    agentOf: async () => "test",
    callAgent,
  } as unknown as TurnRuntime;
  const answer = () =>
    events.flatMap((item) => (item.type === "message.delta" ? [item.data.delta] : [])).join("");
  return { store, redis, runtime, content, answer, callAgent };
}

function turn(text: string, purpose: "people" | "activity" = "people") {
  const assistant = {
    tools: purpose === "people" ? ["match.find", "ui.show_skills"] : ["activity.schedule"],
    ref: "preset:people",
    event_id: randomUUID(),
    purpose,
  } as ResolvedAssistant;
  return {
    id: randomUUID(),
    userId: randomUUID(),
    runId,
    messageId: randomUUID(),
    content: { text, items: [] },
    assistant,
    module: purpose,
    recheck: vi.fn(async (_events?: SseEvent[]) => undefined),
  };
}

it("对话流与落库是同一句完整的话，不截断，上一批简卡先复核原卡再给出工具序号和编号", async () => {
  const { runtime, store, content, answer } = channel();
  const request = turn("我和新叶怎么互补？");
  await runTurn(runtime, request);
  expect(request.recheck).toHaveBeenCalledWith([expect.objectContaining({ data })]);
  expect(content[0]).toContain(person.id);
  expect(content[0]).toContain('"named":true');
  expect(content[0]).not.toContain(person.name);
  expect(answer()).toBe(head + extra);
  expect(store.finish).toHaveBeenCalledWith(expect.objectContaining({ content: head + extra }));
});

it("未发布者可以问详细安排，不读取已有简卡", async () => {
  const { runtime, redis, answer } = channel();
  await runTurn(runtime, turn("请细说", "activity"));
  expect(answer()).toBe(head + extra);
  expect(redis.xRange).not.toHaveBeenCalled();
});

it("之前的推荐已不可用时不交给模型", async () => {
  const { runtime, callAgent, answer } = channel();
  const request = turn("我想认识第一位");
  request.recheck.mockRejectedValueOnce(new Error("测试中的权限撤回"));
  await runTurn(runtime, request);
  expect(callAgent).not.toHaveBeenCalled();
  expect(answer()).toBe("");
});
