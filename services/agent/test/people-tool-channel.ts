import { randomUUID } from "node:crypto";
import {
  toMcpToolName,
  type ASSISTANT_INTERNAL,
  type InternalApi,
  type SkillChartRef,
} from "@jiaoji/schema";
import type { AgentTool } from "@jiaoji/server";
import { vi } from "vitest";
import { createGateway, delegate, type AssistantApi, type TurnDelegation } from "../src/gateway";
import type { Redis } from "../src/replay";
import type { createAgentStore } from "../src/store";
import { sampleChart } from "./chart-harness";
import { createUiTools } from "../src/ui";

const paper = { id: randomUUID(), name: "纸桥组虚构成员" };
const model = { id: randomUUID(), name: "模型组虚构成员" };
const text = "这里是虚构交流经历";
const userId = randomUUID(),
  eventId = randomUUID(),
  conversationId = randomUUID();

function journal(sequence: string[]) {
  let delegation: string | null = null;
  const cache: string[] = [];
  const redis = {
    xRange: async (_key: string, start: string) =>
      cache
        .map((event, index) => ({ id: `${index + 1}-0`, message: { event } }))
        .slice(Number(start.slice(1).split("-")[0])),
    get: async () => delegation,
    del: async () => {
      const existed = delegation !== null;
      delegation = null;
      return Number(existed);
    },
    set: async (_key: string, value: string) => {
      delegation = value;
    },
    eval: async (_script: string, input: { arguments: string[] }) => {
      const data = input.arguments[0]!;
      if (data.includes("ui.directive")) sequence.push("card");
      return cache.push(data);
    },
  } as unknown as Redis;
  return { redis, cache };
}

function fixture() {
  const history = { expected_ids: [] as string[], require_history: false };
  const sequence: string[] = [];
  const { redis, cache } = journal(sequence);
  const rememberPeople = vi.fn(
    async (_id: string, _owner: string, _event: string, ids: string[]) => {
      sequence.push("save");
      history.expected_ids = [...new Set([...history.expected_ids, ...ids])];
      history.require_history = true;
    },
  );
  const store = {
    audit: vi.fn(),
    peopleHistory: async () => history,
    rememberPeople,
  } as unknown as ReturnType<typeof createAgentStore>;
  const matches = {
    skillChart: vi.fn(async ({ chart }: { chart: SkillChartRef }) => sampleChart(chart, userId)),
    sessionVisible: vi.fn(async () => {
      sequence.push("check");
      return { visible: true };
    }),
  };
  return { redis, matches, store, rememberPeople, cache, sequence, history };
}

export function response(value: unknown, directives: unknown[] = []) {
  return {
    denied: null,
    output: { value, placeholders: directives.map(() => randomUUID()) },
    directives,
  };
}

function invoke(
  gateway: ReturnType<typeof createGateway>,
  runId: string,
  key: string,
  tool: string,
) {
  return async (input: unknown = {}) => {
    const result = await gateway.request("/" + tool.split(".")[0], {
      method: "POST",
      headers: {
        authorization: "Bearer " + key,
        "x-run-id": runId,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: toMcpToolName(tool), arguments: input },
      }),
    });
    return ((await result.json()) as { result: { isError: boolean; content: { text: string }[] } })
      .result;
  };
}

function assistant() {
  const call = vi.fn<InternalApi<typeof ASSISTANT_INTERNAL>["call"]>(async () =>
    response({ answer: text }),
  );
  const enabled = ["match.find", "ui.ask_choice", "ui.show_skills"];
  const api: AssistantApi = {
    resolve: vi.fn(async () => ({
      assistant: {
        event_id: eventId,
        ref: "preset:people",
        purpose: "people" as const,
        enabled: true,
        reviewable: true,
        customized: false,
        name: "活动助手",
        instructions: "测试",
        skill: null,
        tools: enabled,
      },
    })),
    call,
  };
  return { call, api, enabled };
}

export async function channel(
  tool: string,
  disconnected = false,
  expectedChart?: TurnDelegation["expectedChart"],
) {
  const context = fixture();
  const { redis, store, matches } = context;
  const runId = randomUUID(),
    key = randomUUID();
  const renew = () =>
    delegate(redis, runId, {
      userId,
      conversationId,
      turn: 1,
      expectedChart,
      assistant: { event_id: eventId, ref: "preset:people", purpose: "people" },
    });
  await renew();
  const { call, api, enabled } = assistant();
  const tools: AgentTool[] = [
    ...createUiTools(redis).filter((item) => item.auditName === "ui.ask_choice"),
    {
      namespace: tool.split(".")[0]!,
      definition: { name: toMcpToolName(tool), inputSchema: { type: "object" } },
      run: vi.fn(),
    },
  ];
  const gateway = createGateway(redis, store, key, tools, api, disconnected ? undefined : matches);
  return {
    ...context,
    call,
    enabled,
    renew,
    ask: invoke(gateway, runId, key, tool),
    choice: invoke(gateway, runId, key, "ui.ask_choice"),
  };
}

export { paper, model, text, userId, eventId, conversationId };
