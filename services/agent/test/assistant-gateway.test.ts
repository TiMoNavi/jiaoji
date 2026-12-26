import { randomUUID } from "node:crypto";
import { toMcpToolName, type ResolvedAssistant } from "@jiaoji/schema";
import type { AgentTool } from "@jiaoji/server";
import { expect, it, vi } from "vitest";
import { createGateway, delegate, type AssistantApi } from "../src/gateway";
import type { Redis } from "../src/replay";
import type { createAgentStore } from "../src/store";

function tools(run: AgentTool["run"]): AgentTool[] {
  return [
    "ui.ask_choice",
    "ui.confirm_facts",
    "profile.propose",
    "event.propose",
    "match.find",
  ].map((name) => ({
    namespace: name.split(".")[0]!,
    definition: { name: toMcpToolName(name), inputSchema: { type: "object" } },
    run,
  }));
}

function workshop() {
  const assistant: ResolvedAssistant = {
    ref: "preset:people",
    purpose: "activity",
    event_id: randomUUID(),
    enabled: true,
    reviewable: true,
    revision: "1",
    name: "工坊问答",
    instructions: "",
    skill: null,
    customized: true,
    tools: ["ui.ask_choice"],
  };
  const resolve = vi.fn(async () => ({ assistant }));
  const call: AssistantApi["call"] = vi.fn(async () => ({
    denied: "工坊未开放找人",
    directives: [],
    output: null,
  }));
  return { resolve, call, assistant };
}

function channel() {
  const entries = new Map<string, string>();
  const redis = {
    get: async (key: string) => entries.get(key) ?? null,
    set: async (key: string, value: string) => void entries.set(key, value),
    eval: async () => 1,
  } as unknown as Redis;
  const audit = vi.fn();
  const store = { audit } as unknown as ReturnType<typeof createAgentStore>;
  return { redis, store, audit };
}

async function session(missing = false) {
  const { redis, store, audit } = channel();
  const api = workshop();
  const run = vi.fn(async () => ({ done: true }));
  const { event_id, ref, purpose } = api.assistant;
  const runId = randomUUID();
  const userId = randomUUID();
  await delegate(redis, runId, {
    userId,
    conversationId: randomUUID(),
    turn: 1,
    assistant: { event_id, ref, purpose },
  });
  const key = randomUUID();
  const gateway = createGateway(redis, store, key, tools(run), missing ? undefined : api);
  return { ...api, ...client(gateway, key, runId), run, userId, audit };
}

function client(gateway: ReturnType<typeof createGateway>, key: string, runId: string) {
  const post = (namespace: string, method: string, params = {}) =>
    gateway.request("/" + namespace, {
      method: "POST",
      headers: {
        authorization: "Bearer " + key,
        "x-run-id": runId,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
  return {
    async invoke(name: string) {
      const response = await post(name.split(".")[0]!, "tools/call", {
        name: toMcpToolName(name),
        arguments: {},
      });
      const body = (await response.json()) as { result: { content: { text: string }[] } };
      return JSON.parse(body.result.content[0]!.text) as Record<string, unknown>;
    },
    async list(namespace: string) {
      const response = await post(namespace, "tools/list");
      const body = (await response.json()) as { result: { tools: { name: string }[] } };
      return body.result.tools.map(({ name }) => name);
    },
  };
}

it("活动助手不能绕开能力目录，借画像、办活动或确认工具操作", async () => {
  const { invoke, run, call, audit } = await session();
  for (const name of ["ui.confirm_facts", "profile.propose", "event.propose"]) {
    expect(await invoke(name)).toHaveProperty("error");
  }
  expect(call).not.toHaveBeenCalled();
  expect(audit).toHaveBeenCalledTimes(3);
  for (const entry of audit.mock.calls) expect(entry.at(-1)).toBe(false);
  expect(run).not.toHaveBeenCalled();
});

it("通用选择卡也要复核入口、活动和开关", async () => {
  const { invoke, run, resolve, assistant, userId } = await session();
  expect(await invoke("ui.ask_choice")).toEqual({ done: true });
  expect(resolve).toHaveBeenCalledWith({ user_id: userId, preset: "people", purpose: "activity" });
  const eventId = assistant.event_id;
  assistant.event_id = randomUUID();
  expect(await invoke("ui.ask_choice")).toHaveProperty("error");
  assistant.event_id = eventId;
  assistant.enabled = false;
  expect(await invoke("ui.ask_choice")).toHaveProperty("error");
  expect(run).toHaveBeenCalledTimes(1);
});

it("助手授权接口未接入时，带活动助手委派的请求不能回退到直接调用", async () => {
  const { invoke, run } = await session(true);
  expect(await invoke("match.find")).toHaveProperty("error");
  expect(await invoke("ui.ask_choice")).toHaveProperty("error");
  expect(run).not.toHaveBeenCalled();
});

it("已登记的能力只交给助手服务并保留普通活动入口标识", async () => {
  const { invoke, run, call, audit } = await session();
  expect(await invoke("match.find")).toMatchObject({ error: "工坊未开放找人" });
  expect(call).toHaveBeenCalledWith(expect.objectContaining({ purpose: "activity" }));
  expect(audit.mock.calls[0]?.at(-1)).toBe(false);
  expect(run).not.toHaveBeenCalled();
});

it("已带委派的模型只看到本轮获准的工具，关闭后连通用选择卡也不列出", async () => {
  const { list, assistant, run } = await session();
  expect(await list("ui")).toEqual(["ui_ask_choice"]);
  expect(await list("profile")).toEqual([]);
  expect(await list("match")).toEqual([]);
  assistant.enabled = false;
  expect(await list("ui")).toEqual([]);
  expect(run).not.toHaveBeenCalled();
});
