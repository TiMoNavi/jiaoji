import { randomUUID } from "node:crypto";
import { createLibreChatAgents, type RuntimeAgents } from "@jiaoji/agent/librechat-agents";
import type { ResolvedAssistant } from "@jiaoji/schema";
import { expect, it } from "vitest";

const assistant: ResolvedAssistant = {
  ref: randomUUID(),
  event_id: randomUUID(),
  enabled: true,
  customized: true,
  name: "本场向导",
  instructions: "规则",
  skill: "jiaoji-people-finder",
  tools: ["match.event_info", "ui.ask_choice", "ui.show_skills"],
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
    tools: [
      "match_event_info_mcp_jiaoji-match",
      "ui_ask_choice_mcp_jiaoji-ui",
      "ui_show_skills_mcp_jiaoji-ui",
    ],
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

it.each(["match_event_info_mcp_jiaoji-match", "ui_show_skills_mcp_jiaoji-ui"])(
  "LibreChat 漏掉已启用工具 %s 时拒绝登记",
  async (drop) => {
    const { manager, rows } = setup({ drop });
    await expect(manager.ensure(assistant)).rejects.toThrow("没有给助手配上全部工具");
    expect(rows.size).toBe(0);
  },
);
