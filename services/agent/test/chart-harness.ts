import { randomUUID } from "node:crypto";
import { expect, vi } from "vitest";
import type { ResolvedAssistant, SkillChart, SkillChartRef, SseEvent } from "@jiaoji/schema";
import type { AgentMessage } from "../src/librechat";
import type { TurnDelegation } from "../src/gateway";
import { appendEvent, eventsAfter, type Redis, type EventBody } from "../src/replay";
import { runTurn, type Turn, type TurnRuntime } from "../src/turn";
import { chartKey, restoreChartReplies } from "../src/answers/chart-review";
import type { Reviewer } from "../src/answers/reviewer";

export const first = { id: randomUUID(), name: "木桥" };
export const other = { id: randomUUID(), name: "绿弦" };
export const question = "想看看全场参与者的技能分布图";
export const claimed = "全场能力分布图已放进对话，可以点开查看原话和出处。";

function journal() {
  let run = randomUUID();
  const events: SseEvent[] = [];
  const grants: TurnDelegation[] = [];
  const redis = {
    get: async () => run,
    del: async () => 1,
    xRange: vi.fn(async (_key: string, start: string) => {
      const after = Number(start.slice(1).split("-")[0]);
      return events.slice(after, after + 128).map((event) => ({
        id: event.id + "-0",
        message: { event: JSON.stringify(event) },
      }));
    }),
    eval: async (_script: string, query: { arguments: string[] }) => {
      const raw = query.arguments[0]!;
      if (query.arguments[1]?.startsWith("{")) grants.push(JSON.parse(query.arguments[1]));
      if (!raw.startsWith("{")) return 1;
      const id = events.length + 1;
      events.push({ ...JSON.parse(raw), id });
      return id;
    },
  } as unknown as Redis;
  return { events, redis, grants, next: () => (run = randomUUID()) };
}

type ResponsePlan = {
  answer: string;
  before?: () => Promise<void>;
  purpose?: "people" | "activity";
  disabled?: boolean;
  withdraw?: boolean;
};

/** 测流程时默认核对通过。传 undefined 模拟没配核对服务。 */
export const pass: Reviewer = async () => ({ ok: true });

function assistant(redis: Redis, reviewer?: Reviewer) {
  const history: AgentMessage[] = [];
  const store = {
    begin: async () => ({ seq: history.length + 1, context: [...history] }),
    finish: vi.fn(async ({ content }: { content: string }) => {
      history.push({ role: "assistant", content });
    }),
  };
  let reply: ResponsePlan;
  const send = vi.fn(async function* (_agent: string, _run: string, _messages: AgentMessage[]) {
    yield { text: reply.answer.slice(0, 5) };
    await reply.before?.();
    yield { text: reply.answer.slice(5), finish: "stop" as const };
  });
  const runtime = {
    store,
    redis,
    agentOf: async () => "offline",
    callAgent: send,
    reviewer,
  } as unknown as TurnRuntime;
  return {
    send,
    runtime,
    store,
    history,
    setReply: (value: ResponsePlan) => {
      reply = value;
    },
  };
}

export function workshop({ reviewer }: { reviewer?: Reviewer } = { reviewer: pass }) {
  const { events, redis, grants, next } = journal();
  const event_id = randomUUID(),
    id = randomUUID(),
    userId = randomUUID();
  const { send, runtime, store, history, setReply } = assistant(redis, reviewer);
  let runId = "";
  const append = async (event: EventBody) => {
    await appendEvent(redis, id, event, runId);
  };
  const submit = async (text: string, response: ResponsePlan) => {
    setReply(response);
    runId = next();
    const request = turn({ event_id, id, runId, userId }, text, response);
    const start = events.length;
    const call = send.mock.calls.length;
    await runTurn(runtime, request);
    const messages = send.mock.calls[call]?.[2] ?? [];
    if (messages.length) expect(messages.at(-1)).toEqual({ role: "user", content: text });
    history.splice(history.length - 1, 0, { role: "user", content: text });
    const fresh = await eventsAfter(redis, id, start);
    await restoreChartReplies(request, request.assistant!, fresh);
    const deltas = fresh.flatMap((event) =>
      event.type === "message.delta" ? [event.data.delta] : [],
    );
    const answer = deltas.join("");
    expect(store.finish).toHaveBeenLastCalledWith(
      expect.objectContaining({
        content: fresh.some((e) => e.chartReply) ? "" : answer,
        status: "completed",
      }),
    );
    return { answer, messages, recheck: request.recheck, deltas };
  };
  return { event_id, userId, id, send, submit, append, grants, events, history };
}

function turn(
  scope: { id: string; event_id: string; runId: string; userId: string },
  text: string,
  options: ResponsePlan,
): Turn {
  const { event_id, ...ids } = scope;
  const purpose = options.purpose ?? "people";
  const people = options.disabled ? ["match.find"] : ["match.find", "ui.show_skills"];
  const assistant: ResolvedAssistant = {
    ref: "preset:people",
    event_id,
    purpose,
    enabled: true,
    reviewable: true,
    customized: false,
    name: "活动助手",
    instructions: "测试",
    skill: null,
    tools: purpose === "people" ? people : ["activity.schedule"],
  };
  return {
    ...ids,
    messageId: randomUUID(),
    content: { text, items: [] },
    module: purpose,
    assistant,
    matches: {
      sessionVisible: async () => ({ visible: true }),
      skillChart: async ({ chart }) => sampleChart(chart, scope.userId),
    },
    recheck: vi.fn(async (events?: SseEvent[]) =>
      options.withdraw &&
      events?.some((event) => event.type === "ui.directive" && event.data.tool === "ui.show_skills")
        ? { ...assistant, tools: ["match.find"] }
        : assistant,
    ),
  };
}

type Room = ReturnType<typeof workshop>;
export function card(room: Room, people = [first, other]) {
  return () =>
    room.append({
      type: "ui.directive",
      data: {
        directive_id: randomUUID(),
        tool: "ui.show_people",
        args: { people },
      },
    });
}

export function chart(
  room: Room,
  kind: SkillChartRef["kind"],
  override: Partial<SkillChartRef> = {},
) {
  const args = {
    kind,
    event_id: room.event_id,
    conversation_id: room.id,
    ...(kind === "event" ? {} : { person_id: first.id }),
    ...override,
  };
  return () =>
    room.append({
      type: "ui.directive",
      data: {
        directive_id: chartKey(sampleChart(args, room.userId)),
        tool: "ui.show_skills",
        args,
      },
    });
}

export function sampleChart({ kind, person_id }: SkillChartRef, userId: string): SkillChart {
  const peer = { ...first, id: person_id ?? first.id, self: false };
  const me = { id: userId, name: "你", self: true };
  const people = kind === "pair" ? [me, peer] : [peer];
  const rows = people.map(({ id, self }) => {
    const skill = self ? "木工" : "收音";
    const evidence = [
      {
        person_id: id,
        fact_id: "f",
        kind: "practice" as const,
        quote: "我做过" + skill,
        source: "经历",
      },
    ];
    return { skill, count: 1, evidence };
  });
  return { kind, people, rows };
}
