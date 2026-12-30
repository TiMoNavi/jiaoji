import { randomUUID } from "node:crypto";
import {
  AssistantBinding,
  BUILTIN_LENSES,
  EventContext,
  ProfileData,
  SseEvent,
  UiDirective,
} from "@jiaoji/schema";
import { createGateway, delegateCurrentTurn } from "@jiaoji/agent/gateway";
import { turnLock, type Redis } from "@jiaoji/agent/replay";
import { submitSession } from "@jiaoji/agent/session";
import { createAgentStore } from "@jiaoji/agent/store";
import type { MatchReview } from "@jiaoji/agent/people-check";
import { createAssistantService } from "@jiaoji/assistant";
import type { Db } from "@jiaoji/db";
import { sessionKey } from "@jiaoji/match/service/sessions";
import {
  MemorySessions,
  createMatchService,
  createMatchTools,
  createSeedMatchData,
} from "@jiaoji/match";
import type { ChatRequest } from "@jiaoji/match";
import { createUiTools } from "@jiaoji/agent/ui";
import { type AgentTool, type Delegation, type ToolContext } from "@jiaoji/server";
import { fakeChat } from "./fake-match-chat";

export const ids = {
  me: "00000000-0000-4000-8000-000000000001",
  mr: "00000000-0000-4000-8000-0000000000a1",
  algo: "00000000-0000-4000-8000-0000000000a2",
  design: "00000000-0000-4000-8000-0000000000a3",
};
const seed: Parameters<typeof createSeedMatchData>[0] = {
  people: [
    {
      id: ids.me,
      name: "苏宁远",
      facts: [{ id: "self", role: "offer", block: "skills", text: "能用 MR 做原型" }],
    },
    {
      id: ids.mr,
      name: "林夏",
      tagline: "做 MR 和空间计算",
      tags: ["MR", "Unity"],
      facts: [
        {
          id: "f_mr1",
          role: "evidence",
          block: "awards",
          text: "全国一等奖（获奖作品：万象元伴 AI+MR 空间计算系统）",
        },
        {
          id: "f_mr2",
          role: "offer",
          block: "skills",
          text: "熟练运用 Unity、C#、Meta XR SDK 构建 MR 空间交互。联系我 13812345678",
        },
      ],
    },
    {
      id: ids.algo,
      name: "周衍",
      tagline: "算法",
      tags: ["算法"],
      facts: [
        {
          id: "f_al1",
          role: "evidence",
          block: "awards",
          text: "ICPC 全国邀请赛金奖，蓝桥杯全国二等奖",
        },
        { id: "f_al2", role: "offer", block: "skills", text: "擅长动态场景重建与视觉算法" },
      ],
    },
    {
      id: ids.design,
      name: "何晴",
      tagline: "设计",
      tags: ["设计"],
      facts: [
        {
          id: "f_de1",
          role: "offer",
          block: "skills",
          text: "产品设计与交互原型，做过三个获奖作品的视觉",
        },
      ],
    },
  ],
};

const event = EventContext.parse({
  id: "00000000-0000-4000-8000-0000000000e1",
  title: "AI 产品共创活动",
  description: "用 AI 与产品方法组队完成原型",
  starts_at: "2026-12-18T06:00:00.000Z",
  ends_at: "2026-12-18T09:30:00.000Z",
  location: "上海市徐汇区",

  registered_count: seed.people.length,
  current_phase: "team",
  profile: {
    kind: "hackathon",
    size: 150,
    version: 1,
    audience: "AI 与产品实践者",
    match_goals: ["组队共创"],
    phases: [{ id: "team", label: "组队", goal: "组队共创" }],
    lens: BUILTIN_LENSES.pro,
  },
});

interface Scenario {
  delivered?: boolean;
  unsupported?: boolean;
  empty?: boolean;
  withPage?: boolean;
  differentEvent?: boolean;
}

// 只有确认交付的推荐才有推荐号。仅在需要这步的工具测试中模拟入账，不干预模型选择。
const delivery: NonNullable<Parameters<typeof createMatchService>[0]["delivery"]> = {
  briefFields: () => ({ tagline: "本场参与者", tags: [] }),
  filter: async (cards) => cards,
  confirm: async (people) =>
    people.map((person) => ({ ...person, recommendation_id: randomUUID() })),
  react: async () => {},
  browse: async () => {
    throw new Error("这个用例只从找人结果选人");
  },
};

function participants(options: Scenario) {
  const source = options.differentEvent ? "00000000-0000-4000-8000-0000000000e2" : event.id;
  const data = createSeedMatchData(seed, source);
  if (options.withPage) {
    const profile = data.profile.bind(data);
    data.profile = async (...args) => {
      const p = await profile(...args);
      if (!p) return null;
      const page = ProfileData.parse({
        schemaVersion: 2,
        owner: { displayName: "仅供界面查看" },
        layout: { template: "manual", blocks: [] },
        facts: [],
      });
      return { ...p, page };
    };
  }
  if (options.empty) data.members = async () => [];

  return data;
}

function toolsFor(service: ReturnType<typeof createMatchService>, directives: unknown[]) {
  // 通用 ui 工具直接写事件流：用桩 Redis 接住，和 emitUi 的结果放在一起
  const redis = {
    eval: async (_script: string, eventOptions: { arguments: string[] }) => {
      const event = JSON.parse(eventOptions.arguments[0]!) as { type: string; data: unknown };
      if (event.type === "ui.directive") directives.push(event.data);
      return directives.length;
    },
  } as never;
  // 和 agent 运行时一样：模块自己提供的 ui 工具优先，通用的只补没有的
  const own = createMatchTools(service);
  const provided = new Set(own.map((t) => t.definition.name));
  return new Map<string, AgentTool>(
    [...own, ...createUiTools(redis).filter((t) => !provided.has(t.definition.name))].map((t) => [
      t.definition.name,
      t,
    ]),
  );
}

function modelFor(options: Scenario) {
  const { chat, sent } = fakeChat();
  const wrapped = options.unsupported
    ? async (req: ChatRequest) =>
        req.label === "文案核对" && req.user.includes("适合带你")
          ? { content: JSON.stringify({ unsupported: ["编造的说法"] }) }
          : chat(req)
    : chat;
  return { chat: wrapped, sent };
}

export function setup(options: Scenario = {}) {
  const { chat, sent } = modelFor(options);
  const sessions = new MemorySessions();

  const service = createMatchService({
    data: participants(options),
    delivery: options.delivered ? delivery : undefined,
    chat,
    sessions,
    resolveEvent: async () => event.id,
    eventContext: async () => event,
    random: () => 0,
  });
  const directives: unknown[] = [];
  const tools = toolsFor(service, directives);
  const owner: Delegation = {
    userId: ids.me,
    ...(options.delivered ? { eventId: event.id } : {}),
    conversationId: "00000000-0000-4000-8000-0000000000c1",
    turn: 1,
  };
  const ctx: ToolContext = {
    async emitUi(directive) {
      const checked = UiDirective.parse({ ...directive, directive_id: "d1" });
      directives.push(checked);
      return "d1";
    },
  };
  const call = async (name: string, input: unknown) => {
    const tool = tools.get(name);
    if (!tool) throw new Error(`没有工具 ${name}`);
    // 测试里按路径读工具返回的 JSON，用宽松类型
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return tool.run(owner, input, ctx) as Promise<Record<string, any>>;
  };
  return { call, directives, sent, service, sessions, owner, tools };
}

function gatewayCall(gateway: ReturnType<typeof createGateway>, runId: string) {
  return async (name: string, args: unknown) => {
    const response = await gateway.request("/match", {
      method: "POST",
      headers: {
        authorization: "Bearer secret",
        "x-run-id": runId,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: args },
      }),
    });
    const body = (await response.json()) as {
      result: { isError: boolean; content: { text: string }[] };
    };
    return body.result;
  };
}

function turnCache(conversationId: string, runId: string) {
  const store = new Map([[turnLock(conversationId), runId]]);
  const events: SseEvent[] = [];
  const redis = {
    get: async (key: string) => store.get(key) ?? null,
    del: async (key: string) => Number(store.delete(key)),
    eval: async (_script: string, options: { keys: string[]; arguments: string[] }) => {
      const { keys, arguments: args } = options;
      // 委派与写事件的脚本都要求本轮仍持有会话锁。
      if (keys.length === 3) {
        if (store.get(keys[0]!) !== args[0] || store.has(keys[1]!)) return 0;
        store.set(keys[2]!, args[1]!);
        return 1;
      }
      if (keys.length !== 4 || store.has(keys[2]!) || store.get(keys[3]!) !== args[2]) return 0;
      events.push(SseEvent.parse({ ...JSON.parse(args[0]!), id: events.length + 1 }));
      return events.length;
    },
  } as unknown as Redis;
  return { redis, events };
}

function eventAssistant(db: Db, tools: AgentTool[]) {
  const standing = {
    role: "member" as const,
    participant: true,
    onsite: false,
    event: { id: event.id, ended: false, admission_id: randomUUID() },
  };
  const noDefault = async () => ({ event_id: null });
  return createAssistantService(db, {
    tools,
    signups: {
      matchEvent: noDefault,
      currentEvent: noDefault,
      standing: async ({ event_id, user_id, verify_event }) => ({
        standing: verify_event && event_id === event.id && user_id === ids.me ? standing : null,
      }),
    },
    activities: { enabledKinds: async () => ({ kinds: [] }) },
    profiles: {
      publishedUserIds: async ({ ids: requested }) => ({
        ids: requested.filter((id) => seed.people.some((person) => person.id === id)),
        public_ids: [],
      }),
    },
  }).api;
}

function matchReview({ sessions, owner }: ReturnType<typeof setup>): MatchReview {
  return {
    async sessionVisible({ user_id, session_id, event_id, expected_ids, require_history }) {
      if (user_id !== owner.userId || session_id !== owner.conversationId || event_id !== event.id)
        return { visible: false };
      const { seen } = await sessions.get(sessionKey(owner));
      const hasHistory = seen.length > 0;
      return {
        visible:
          require_history === hasHistory &&
          expected_ids.length === seen.length &&
          seen.every((id) => expected_ids.includes(id)),
      };
    },
  };
}

export async function matchGateway(db: Db) {
  const scenario = setup({ delivered: true });
  const { userId, conversationId } = scenario.owner;
  const tools = [...scenario.tools.values()];
  const assistants = eventAssistant(db, tools);
  const matches = matchReview(scenario);
  const store = createAgentStore(db, matches);
  const session = await submitSession(
    {
      store,
      assistants,
      matches,
      id: conversationId,
      userId,
      expectedEventId: event.id,
      account: async () => userId,
    },
    "people",
  );
  const assistant = AssistantBinding.parse(session.assistant);
  const runId = randomUUID();
  const { redis, events } = turnCache(conversationId, runId);
  const { seq } = await store.begin({
    userId,
    conversationId,
    runId,
    messageId: randomUUID(),
    model: "fake",
    content: "找 MR 队友",
  });
  const gateway = createGateway(redis, store, "secret", tools, assistants, matches);
  const call = gatewayCall(gateway, runId);
  const grant = () =>
    delegateCurrentTurn(redis, runId, { userId, conversationId, turn: seq, assistant });
  return { call, runId, events, grant, eventId: event.id, conversationId };
}
