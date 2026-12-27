/**
 * 助手服务（17）：主办方勾选能力，调用时按三道检查放行。
 * 服务在只能访问自己表的数据库角色下跑；活动身份用假的接口给。
 */
import { randomUUID } from "node:crypto";
import { createGateway, delegate } from "@jiaoji/agent/gateway";
import { createLibreChatAgents, type RuntimeAgents } from "@jiaoji/agent/librechat-agents";
import { capabilityCalls } from "@jiaoji/assistant/db";
import { createAssistantModule } from "@jiaoji/assistant";
import { createAssistantService } from "@jiaoji/assistant/service";
import type { Db } from "@jiaoji/db";
import { ASSISTANT_ROLE, roleStatements } from "@jiaoji/db/roles";
import { createTestDb } from "@jiaoji/db/testing";
import {
  ACTIVITY_KINDS,
  CAPABILITIES,
  MATCH_TOOLS,
  toMcpToolName,
  type Capability,
  type ResolvedAssistant,
} from "@jiaoji/schema";
import { createApp, type AgentTool } from "@jiaoji/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const organizer = randomUUID();
const member = randomUUID();
const outsider = randomUUID();
const people = [{ id: randomUUID(), name: "许跃", tagline: "纸桥结构设计", tags: ["折纸"] }];

const ran: string[] = [];
const fakeTool = (name: string): AgentTool => ({
  namespace: name.split(".")[0]!,
  auditName: name,
  definition: { name: toMcpToolName(name), inputSchema: { type: "object" } },
  async run(owner, _input, ctx) {
    ran.push(`${name}:${owner.userId}`);
    if (name !== "match.find") return { ok: true };
    return {
      card: await ctx!.emitUi({ tool: "ui.show_people", args: { people } }),
    };
  },
});
const tools = CAPABILITIES.flatMap((capability) => capability.tools).map(fakeTool);

let own: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
let eventId: string;

const events = {
  matchEvent: async ({ user_id }: { user_id: string }) => ({
    event_id: user_id === outsider ? null : eventId,
  }),
  currentEvent: async () => ({ event_id: eventId }),
  standing: async ({ user_id }: { user_id: string }) => ({
    standing:
      user_id === outsider
        ? null
        : {
            role: user_id === organizer ? ("organizer" as const) : ("member" as const),
            participant: true,
            onsite: false,
          },
  }),
};
const service = (registry?: readonly Capability[]) =>
  createAssistantService(db, {
    signups: events,
    activities: { enabledKinds: async () => ({ kinds: [...ACTIVITY_KINDS] }) },
    profiles: { publishedUserIds: async ({ ids }) => ({ ids, public_ids: [] }) },
    tools,
    registry,
  });

const settings = {
  name: "本场向导",
  instructions: "本场主题是可持续设计，语气活泼一点。",
  capabilities: ["event.info"],
  enabled: true,
  version: 0,
};

async function call(name: string, userId = member, given?: { ref: string; event_id: string }) {
  const { api } = service();
  const binding = given ?? (await api.resolve({ user_id: userId, preset: "people" })).assistant;
  return api.call({
    ref: binding.ref,
    event_id: binding.event_id,
    owner: { userId, conversationId: randomUUID(), turn: 1 },
    namespace: name.split(".")[0]!,
    name: toMcpToolName(name),
    input: {},
  });
}

beforeAll(async () => {
  own = await createTestDb();
  db = own.db as unknown as Db;
  for (const statement of roleStatements) await own.pg.exec(statement);
  await own.pg.exec(`SET ROLE ${ASSISTANT_ROLE}`);
}, 90_000);
afterAll(async () => {
  await own?.pg.close();
});
beforeEach(() => {
  eventId = randomUUID();
  ran.length = 0;
});

describe("能力目录", () => {
  it("找人的工具都归进能力，一个工具只归一项", () => {
    const listed = CAPABILITIES.flatMap((capability) => capability.tools);
    expect(new Set(listed).size).toBe(listed.length);
    for (const tool of MATCH_TOOLS) expect(listed).toContain(tool.name);
  });
});

it("配置 · 没改过用默认值，所有能力都开着；主办方保存后换成自己的配置", async () => {
  const { api, save, list } = service();
  const enabled = () => api.matchEnabled({ user_id: member, event_id: eventId });
  expect((await enabled()).enabled).toBe(true);
  const before = (await api.resolve({ user_id: member, preset: "people" })).assistant;
  expect(before).toMatchObject({ ref: "preset:people", customized: false, enabled: true });
  expect(before.tools).toEqual(expect.arrayContaining(["match.find", "ui.ask_choice"]));

  const saved = await save(organizer, eventId, "people", settings);
  expect(saved).toMatchObject({ version: 1, name: "本场向导" });
  expect((await enabled()).enabled).toBe(false);
  const after = (await api.resolve({ user_id: member, preset: "people" })).assistant;
  expect(after).toMatchObject({ customized: true, event_id: eventId });
  expect(after.tools).toEqual(["match.event_info", "ui.ask_choice"]);
  // 平台规则排在主办方说明前面
  expect(after.instructions.indexOf("jiaoji-people-finder")).toBeLessThan(
    after.instructions.indexOf("可持续设计"),
  );
  expect((await list(organizer, eventId)).capabilities.every((c) => c.available)).toBe(true);
});

it("配置 · 只有主办方能看和改；旧版本、未知能力、联系方式都存不进去", async () => {
  const { save, list } = service();
  await expect(list(member, eventId)).rejects.toMatchObject({ code: "forbidden" });
  await expect(save(member, eventId, "people", settings)).rejects.toMatchObject({
    code: "forbidden",
  });
  await expect(save(outsider, eventId, "people", settings)).rejects.toMatchObject({
    code: "not_found",
  });
  await save(organizer, eventId, "people", settings);
  await expect(save(organizer, eventId, "people", settings)).rejects.toMatchObject({
    code: "conflict",
  });
  for (const bad of [
    { capabilities: ["contact.read"] },
    { instructions: "有问题打 13800138000" },
  ]) {
    await expect(
      save(organizer, eventId, "people", { ...settings, ...bad, version: 1 }),
    ).rejects.toMatchObject({ code: "validation_failed" });
  }
});

it("配置 · 主办方专用的能力不能勾给参与者的助手", async () => {
  const registry: Capability[] = [
    { ...CAPABILITIES[0]!, name: "event.manage", audience: "organizer" },
  ];
  await expect(
    service(registry).save(organizer, eventId, "people", {
      ...settings,
      capabilities: ["event.manage"],
    }),
  ).rejects.toMatchObject({ code: "validation_failed" });
});

it("调用时的检查 · 勾了的转给提供方执行，卡片和占位编号随结果带回", async () => {
  const result = await call("match.find");
  expect(result.denied).toBeNull();
  expect(ran).toEqual([`match.find:${member}`]);
  expect(result.directives).toEqual([{ tool: "ui.show_people", args: { people } }]);
});

it("调用时的检查 · 没勾、已关闭、不在本场，都不执行；记录里没有用户和内容", async () => {
  const { api, save } = service();
  // 对话开始时还是默认配置，中途主办方收窄了：下一次调用就按新的算
  const { assistant } = await api.resolve({ user_id: member, preset: "people" });
  const binding = { ref: assistant.ref, event_id: eventId };
  await save(organizer, eventId, "people", settings);
  expect((await call("match.find", member, binding)).denied).toContain("搜索合适的人");
  expect((await call("match.event_info", member, binding)).denied).toBeNull();
  expect((await call("match.event_info", outsider, binding)).denied).toContain("不在这场活动");
  await save(organizer, eventId, "people", { ...settings, enabled: false, version: 1 });
  expect((await call("match.event_info", member, binding)).denied).toContain("关闭");
  expect(ran).toEqual([`match.event_info:${member}`]);

  const rows = (await db.select().from(capabilityCalls)).filter((r) => r.eventId === eventId);
  expect(rows.map((row) => row.outcome).sort()).toEqual(["denied", "denied", "denied", "ok"]);
  expect(JSON.stringify(rows)).not.toContain(member);
});

it("调用时的检查 · 拿别场活动的助手编号来用不行；不归助手管的工具不给转发", async () => {
  const { api, save } = service();
  await save(organizer, eventId, "people", settings);
  const { ref } = (await api.resolve({ user_id: member, preset: "people" })).assistant;
  const borrowed = await call("match.event_info", member, { ref, event_id: randomUUID() });
  expect(borrowed.denied).toContain("关闭");
  await expect(call("profile.propose")).rejects.toMatchObject({ code: "not_found" });
  expect(ran).toEqual([]);
});

it("调用时的检查 · 回答到一半切换了活动，旧活动的授权不能用来查新活动", async () => {
  const binding = { ref: "preset:people", event_id: eventId };
  eventId = randomUUID();
  expect((await call("match.find", member, binding)).denied).toContain("切换到另一场活动");
  expect(ran).toEqual([]);
});

it("调用时的检查 · 服务账号读不到别的服务的表", async () => {
  await expect(own.pg.query("select * from event.events")).rejects.toThrow(/permission denied/);
});

const shownPeople = people.map((person) => person.id);
const reviewStore = {
  audit: async () => {},
  peopleHistory: async () => ({ expected_ids: shownPeople, require_history: true }),
  rememberPeople: async () => {},
};

const run = async (tool: string, assistant?: { ref: string; event_id: string }) => {
  const kept = new Map<string, string>();
  const redis = {
    get: async (key: string) => kept.get(key) ?? null,
    set: async (key: string, value: string) => void kept.set(key, value),
    eval: async () => 1,
  } as never;
  const runId = randomUUID();
  await delegate(redis, runId, {
    userId: member,
    conversationId: randomUUID(),
    turn: 1,
    assistant,
  });
  const gateway = createGateway(
    redis,
    reviewStore as never,
    "secret",
    [...tools, fakeTool("profile.get_context")],
    service().api,
    { sessionVisible: async () => ({ visible: true }) },
  );
  const response = await gateway.request(`http://x/${tool.split(".")[0]}`, {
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
      params: { name: toMcpToolName(tool), arguments: {} },
    }),
  });
  const body = (await response.json()) as { result: { content: { text: string }[] } };
  return JSON.parse(body.result.content[0]!.text) as Record<string, unknown>;
};

it("对话服务的网关 · 归助手管的工具要有助手授权；别的工具照旧直接执行", async () => {
  expect(await run("match.browse")).toHaveProperty("error");
  expect(ran).toEqual([]);
  const binding = { ref: "preset:people", event_id: eventId };
  // 卡片已经由网关推送，占位编号换成了真实编号
  expect((await run("match.find", binding)).card).toMatch(/^[0-9a-f-]{36}$/);
  await service().save(organizer, eventId, "people", settings);
  expect((await run("match.find", binding)).error).toContain("搜索合适的人");
  expect(await run("profile.get_context")).toEqual({ ok: true });
  expect(ran).toEqual([`match.find:${member}`, `profile.get_context:${member}`]);
});

const assistant: ResolvedAssistant = {
  ref: randomUUID(),
  event_id: randomUUID(),
  enabled: true,
  customized: true,
  name: "本场向导",
  instructions: "规则",
  skill: "jiaoji-people-finder",
  tools: ["match.event_info", "ui.ask_choice"],
};

function mockLibreChat(drop: string) {
  const requests: string[] = [];
  const agents = new Map<string, unknown>();
  let logins = 0;
  let valid = "";
  const send = (async (url: URL, init: RequestInit) => {
    const auth = (init.headers as Record<string, string>).Authorization;
    const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    const body = init.body ? (JSON.parse(String(init.body)) as { tools?: string[] }) : {};
    if (url.pathname === "/api/auth/login") {
      valid = `t${++logins}`;
      return reply({ token: valid });
    }
    if (auth !== `Bearer ${valid}`) return reply({}, 401);
    if (url.pathname === "/api/skills")
      return reply({ skills: [{ _id: "skill-1", name: "jiaoji-people-finder" }] });
    requests.push(init.method!);
    const id = url.pathname.split("/")[3] ?? `agent_${agents.size + 1}`;
    if (init.method !== "POST" && !agents.has(id)) return reply({}, 404);
    const saved = { ...body, id, tools: body.tools?.filter((tool) => tool !== drop) };
    if (init.method === "DELETE") agents.delete(id);
    else agents.set(id, saved);
    return reply(saved);
  }) as unknown as typeof fetch;
  return { requests, agents, send, expire: () => (valid = "gone") };
}

function setup({ drop = "" } = {}) {
  const { requests, agents, send, expire } = mockLibreChat(drop);
  const rows = new Map<string, { agentId: string; fingerprint: string }>();
  const store: RuntimeAgents = {
    get: async (ref) => rows.get(ref),
    async claim(ref, agentId, fingerprint) {
      if (!rows.has(ref)) rows.set(ref, { agentId, fingerprint });
      return rows.get(ref)!.agentId;
    },
    update: async (ref, agentId, fingerprint) => void rows.set(ref, { agentId, fingerprint }),
  };
  const manager = createLibreChatAgents({
    baseUrl: "http://librechat",
    email: "a",
    password: "b",
    store,
    fetch: send,
  });
  return { manager, requests, agents, rows, expire };
}

it("LibreChat 里的 Agent · 第一次用到才建，只挂获准的工具；没变就不再请求，变了就更新", async () => {
  const { manager, requests, agents, expire } = setup();
  const [first, second] = await Promise.all([manager.ensure(assistant), manager.ensure(assistant)]);
  expect(first).toBe(second);
  expect(requests).toEqual(["POST"]);
  expect(agents.get(first)).toMatchObject({
    tools: ["match_event_info_mcp_jiaoji-match", "ui_ask_choice_mcp_jiaoji-ui"],
    skills: ["skill-1"],
  });
  expire(); // 登录过期会自动重新登录
  expect(await manager.ensure({ ...assistant, tools: ["ui.ask_choice"] })).toBe(first);
  expect(requests).toEqual(["POST", "PATCH"]);
  agents.clear(); // 在 LibreChat 里被人删了：重建
  expect(await manager.ensure(assistant)).toBeTruthy();
  expect(requests).toEqual(["POST", "PATCH", "PATCH", "POST"]);
});

it("LibreChat 里的 Agent · 另一个进程先建好了：用它的，删掉自己多建的", async () => {
  const { manager, requests, rows, agents } = setup();
  const claim = rows.get.bind(rows);
  let raced = false;
  rows.get = (ref) => {
    if (raced) return claim(ref);
    raced = true;
    rows.set(ref, { agentId: "agent_other", fingerprint: "x" });
    return undefined;
  };
  expect(await manager.ensure(assistant)).toBe("agent_other");
  expect(requests).toEqual(["POST", "DELETE"]);
  expect(agents.size).toBe(0);
});

it("LibreChat 里的 Agent · LibreChat 去掉了某个工具就报错，不登记", async () => {
  const { manager, rows } = setup({ drop: "match_event_info_mcp_jiaoji-match" });
  await expect(manager.ensure(assistant)).rejects.toThrow("没有给助手配上全部工具");
  expect(rows.size).toBe(0);
});

it("管理者可读取、保存并重读开关，拒绝未登录、普通成员和跨站写入", async () => {
  const origin = "https://workshop.example";
  let user: string | null = null;
  const { app } = createApp([createAssistantModule(service(), async () => user, origin)]);
  const path = `/api/assistants/events/${eventId}`;
  const save = (from = origin) =>
    app.request(path + "/people", {
      method: "PUT",
      headers: { origin: from, "content-type": "application/json" },
      body: JSON.stringify({ ...settings, enabled: false }),
    });
  expect((await app.request(path)).status).toBe(401);
  expect((await save()).status).toBe(401);
  user = member;
  expect((await app.request(path)).status).toBe(403);
  expect((await save()).status).toBe(403);
  user = organizer;
  expect((await save("https://unrelated.example")).status).toBe(403);
  expect((await save()).status).toBe(200);
  const read = await app.request(path);
  expect(read.headers.get("cache-control")).toBe("private, no-store");
  expect(await read.json()).toMatchObject({ assistants: [{ enabled: false, version: 1 }] });
  expect((await save()).status).toBe(409);
});
