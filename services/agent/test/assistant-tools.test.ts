import type * as Catalog from "../../../packages/schema/src/generated/extensions/catalog";
import { randomUUID } from "node:crypto";
import { createAssistantService } from "@jiaoji/assistant";
import type { Db } from "@jiaoji/db";
import {
  ACTIVITY_BLOCKS,
  ACTIVITY_KINDS,
  ASSISTANT_BASE_TOOLS,
  CAPABILITIES,
  getTool,
  toMcpToolName,
  type ActivityKind,
  type ResolvedAssistant,
} from "@jiaoji/schema";
import { agentTool, type AgentTool } from "@jiaoji/server";
import { expect, it, vi } from "vitest";
import { createGateway, delegate } from "../src/gateway";
import { createLibreChatAgents, libreChatTool, type RuntimeAgents } from "../src/librechat-agents";
import type { Redis } from "../src/replay";
import type { createAgentStore } from "../src/store";
import { createLibreChat } from "../src/librechat";

// 只替换生成器的目录输入。能力、MCP 契约、助手审批和实际发送请求仍使用正式实现。
vi.mock("../../../packages/schema/src/generated/extensions/catalog", async (importOriginal) => {
  const original = await importOriginal<typeof Catalog>();
  const kind = "walkmap";
  const entry = {
    capability: "activity.walkmap",
    tool: "activity.walkmap",
    audience: "member",
    label: "步行地图",
    description: "公开的集合地点",
    read: "public",
  };
  const sample = original.blockData[original.nativeIds[0]!];
  return {
    ...original,
    blockData: {
      ...original.blockData,
      [kind]: { ...sample, kind, engine: "records", ai: [entry], needs: {}, provides: [] },
    },
    activityIds: [...original.activityIds, kind],
    additionalIds: [...original.additionalIds, kind],
  };
});

const name = "activity.walkmap";
const memberCapabilities = CAPABILITIES.filter((item) => item.audience === "member");
const defaultCapabilities = memberCapabilities.filter(
  (item) => !item.sources || item.defaultEnabled,
);
// 直接按板块说明算增量，避免能力目录漏收了一项，期望值也跟着漏掉。
const otherOptionalTools = ACTIVITY_BLOCKS.flatMap((block) => block.ai)
  .filter(
    (entry) => entry.audience === "member" && !entry.defaultEnabled && entry.capability !== name,
  )
  .map((entry) => entry.tool);
const manifestUrl = new URL(
  "../../../packages/schema/src/generated/extensions/assistant-tools.json",
  import.meta.url,
);
const loader = new URL("../../../infra/librechat/assistant-tools.mjs", import.meta.url);

it("LibreChat 不可用时结束调用，不改请求地址或向其他模型发起请求", async () => {
  const send = vi.fn(async () => new Response(null, { status: 503 }));
  vi.stubGlobal("fetch", send);
  try {
    const origin = "https://assistant.example.invalid";
    const stream = createLibreChat(origin, "fixture")(
      "scoped",
      randomUUID(),
      [],
      new AbortController().signal,
    );
    await expect(stream.next()).rejects.toThrow("LibreChat HTTP 503");
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(
      new URL("/api/agents/v1/chat/completions", origin),
      expect.objectContaining({ redirect: "error" }),
    );
  } finally {
    vi.unstubAllGlobals();
  }
});

type Saved = { name: string; tools: string[]; skills: string[] };
type Issue = (
  path: string,
  body: Saved,
  method: string,
) => Promise<{ id: string; tools: string[] }>;
async function seed(request: Issue) {
  const { readAssistantManifest, seedActivityAgents } = await import(loader.href);
  const catalog = await readAssistantManifest(manifestUrl);
  return seedActivityAgents(request, [{ name: "交集找人", id: "previous" }], "skill-id", catalog);
}

type Settings = { id: string; version: number; capabilities: string[] };
function settingsStore() {
  let settings: Settings | undefined;
  const db = {
    select: () => ({
      from: () => ({
        where: async () =>
          settings
            ? [{ ...settings, preset: "people", name: "纸桥向导", enabled: true, instructions: "" }]
            : [],
      }),
    }),
    insert: () => ({ values: async () => undefined }),
  } as unknown as Db;
  const apply = (capabilities: string[]) => {
    settings = {
      id: settings?.id ?? randomUUID(),
      version: (settings?.version ?? 0) + 1,
      capabilities,
    };
  };
  return { db, apply };
}

function workshop() {
  const eventId = randomUUID(),
    userId = randomUUID(),
    admission_id = randomUUID();
  const { db, apply } = settingsStore();
  const run = vi.fn<AgentTool["run"]>(async () => ({ items: [] }));
  const catalog = CAPABILITIES.flatMap((capability) => capability.tools);
  const tools = [...catalog, ...ASSISTANT_BASE_TOOLS].map((key) => agentTool(getTool(key)!, run));
  const state = { kinds: [...ACTIVITY_KINDS] as ActivityKind[] };
  const here = async () => ({ event_id: eventId });
  const api = createAssistantService(db, {
    signups: {
      matchEvent: here,
      currentEvent: here,
      standing: async () => ({
        standing: {
          role: "organizer",
          participant: true,
          onsite: true,
          event: { id: eventId, admission_id, ended: false },
        },
      }),
    },
    activities: { enabledKinds: async () => state },
    profiles: { publishedUserIds: async () => ({ ids: [userId], public_ids: [] }) },
    tools,
  });
  const resolve = async () =>
    (
      await api.api.resolve({
        user_id: userId,
        event_id: eventId,
        preset: "people",
        purpose: "people",
      })
    ).assistant;
  return { resolve, apply, state, api, userId, eventId, run, tools };
}

function modelDirectory(returned: (list: string[]) => string[] = (tools) => tools) {
  const sent: string[][] = [];
  const existing = new Map<string, { agentId: string; fingerprint: string }>();
  const store: RuntimeAgents = {
    get: async (ref) => existing.get(ref),
    async claim(ref, agentId, fingerprint) {
      existing.set(ref, { agentId, fingerprint });
      return agentId;
    },
    async update(ref, agentId, fingerprint) {
      existing.set(ref, { agentId, fingerprint });
    },
  };
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    expect(url.origin).toBe("https://directory.example.invalid");
    if (url.pathname === "/api/auth/login") return Response.json({ token: randomUUID() });
    if (url.pathname === "/api/skills")
      return Response.json({ skills: [{ id: "skill-id", name: "jiaoji-people-finder" }] });
    expect(url.pathname).toMatch(/^\/api\/agents(?:\/[a-f\d-]+)?$/u);
    const { tools } = JSON.parse(String(init?.body)) as Saved;
    sent.push(tools);
    return Response.json({
      id: url.pathname.split("/")[3] ?? randomUUID(),
      tools: returned(tools),
    });
  };
  const directory = createLibreChatAgents({
    baseUrl: "https://directory.example.invalid",
    email: "host@example.invalid",
    password: randomUUID(),
    store,
    fetch,
  });
  return { sent, send: directory.ensure };
}

async function gateway(room: ReturnType<typeof workshop>, assistant: ResolvedAssistant) {
  const values = new Map<string, string>();
  const redis = {
    get: async (key: string) => values.get(key),
    set: async (key: string, value: string) => values.set(key, value),
    eval: async () => 1,
  } as unknown as Redis;
  const store = { audit: vi.fn() } as unknown as ReturnType<typeof createAgentStore>;
  const run = randomUUID(),
    token = randomUUID();
  await delegate(redis, run, {
    userId: room.userId,
    conversationId: randomUUID(),
    turn: 1,
    eventId: room.eventId,
    assistant,
  });
  const api = createGateway(redis, store, token, room.tools, room.api.api);
  const namespaces = [...new Set(room.tools.map((tool) => tool.namespace))];
  return mcpClient(api, token, run, namespaces);
}

function mcpClient(
  api: ReturnType<typeof createGateway>,
  token: string,
  run: string,
  namespaces: string[],
) {
  async function rpc(namespace: string, method: string, params = {}) {
    const response = await api.request("/" + namespace, {
      method: "POST",
      headers: {
        authorization: "Bearer " + token,
        "x-run-id": run,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    return ((await response.json()) as { result: { isError: boolean; tools: { name: string }[] } })
      .result;
  }
  async function list(namespace: string) {
    const { tools } = await rpc(namespace, "tools/list");
    return tools.map((tool) => namespace + "/" + tool.name);
  }
  return {
    list: async () => (await Promise.all(namespaces.map(list))).flat().sort(),
    invoke: async () =>
      (await rpc("activity", "tools/call", { name: toMcpToolName(name), arguments: {} })).isError,
  };
}

function mcpNames(tools: string[]) {
  return tools.map((key) => getTool(key)!.namespace + "/" + toMcpToolName(key)).sort();
}

it("生成的默认清单与初始化和更新两个 LibreChat 助手时实际发送的清单一致，新板块默认关闭", async () => {
  const room = workshop(),
    actual: Saved[] = [];
  const directory = await room.api.list(room.userId, room.eventId);
  expect(directory.capabilities.find((item) => item.name === name)).toMatchObject({
    available: true,
  });
  expect(directory.assistants[0]?.capabilities).not.toContain(name);
  expect(directory.assistants[0]?.capabilities).toEqual(
    defaultCapabilities.map((item) => item.name),
  );
  const assistant = await room.resolve();
  const tools = defaultCapabilities.flatMap((item) => item.tools);
  expect(assistant.tools).toEqual([...new Set([...tools, ...ASSISTANT_BASE_TOOLS])].sort());
  expect(assistant.tools).not.toContain(name);
  const channel = await gateway(room, assistant);
  expect(await channel.list()).toEqual(mcpNames(assistant.tools));
  expect(await channel.invoke()).toBe(true);
  expect(room.run).not.toHaveBeenCalled();
  const methods: string[] = [];
  await seed(async (_path, body, method) => {
    methods.push(method);
    actual.push(body);
    return { id: randomUUID(), tools: body.tools };
  });
  expect(methods).toEqual(["PATCH", "POST"]);
  for (const body of actual) {
    expect(body.tools).toEqual(assistant.tools.map(libreChatTool));
    expect(body.skills).toEqual(["skill-id"]);
  }
});

it.each([
  { scope: "只打开新增地图", grants: defaultCapabilities, extra: [] },
  { scope: "批量打开所有成员能力", grants: memberCapabilities, extra: otherOptionalTools },
])(
  "$scope 再单独关掉地图，批准的工具、LibreChat 清单和 MCP 列表逐项相同，旧委派失效",
  async ({ grants, extra }) => {
    const room = workshop(),
      chat = modelDirectory();
    const original = await room.resolve();
    const retained = [...new Set([...original.tools, ...extra])].sort();
    const others = grants.map((item) => item.name).filter((key) => key !== name);
    room.apply([...others, name]);
    const opened = await room.resolve();
    expect(opened.tools).toEqual([...retained, name].sort());
    const channel = await gateway(room, opened);
    await chat.send(opened);
    expect(chat.sent[0]).toEqual(opened.tools.map(libreChatTool));
    expect(await channel.list()).toEqual(mcpNames(opened.tools));
    expect(await channel.invoke()).toBe(false);
    expect(room.run.mock.calls[0]?.[0].activitySources).toEqual(["walkmap"]);
    room.apply(others);
    const closed = await room.resolve();
    expect(closed.tools).toEqual(retained);
    await chat.send(closed);
    expect(chat.sent).toEqual([opened.tools.map(libreChatTool), closed.tools.map(libreChatTool)]);
    expect(await channel.list()).toEqual([]);
    expect(await channel.invoke()).toBe(true);
    const fresh = await gateway(room, closed);
    expect(await fresh.list()).toEqual(mcpNames(closed.tools));
    expect(await fresh.invoke()).toBe(true);
    expect(room.run).toHaveBeenCalledTimes(1);
  },
);

it("关闭板块后撤回工具，LibreChat 回执多出旧权限也不能登记", async () => {
  const room = workshop();
  room.apply(CAPABILITIES.map((item) => item.name));
  const old = await room.resolve();
  const channel = await gateway(room, old);
  room.state.kinds = room.state.kinds.filter((key) => String(key) !== "walkmap");
  const updated = await room.resolve();
  expect(updated.tools).not.toContain(name);
  expect(await channel.invoke()).toBe(true);
  expect(room.run).not.toHaveBeenCalled();
  const stale = modelDirectory((tools) => [...tools, libreChatTool(name)]);
  await expect(stale.send(updated)).rejects.toThrow(/没有给助手配上全部工具/u);
  await expect(
    seed(async (_path, body) => ({
      id: randomUUID(),
      tools: [...body.tools, libreChatTool(name)],
    })),
  ).rejects.toThrow(/清单不一致/u);
});
