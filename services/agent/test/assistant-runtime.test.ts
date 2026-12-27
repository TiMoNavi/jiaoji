import { randomUUID } from "node:crypto";
import type { ResolvedAssistant } from "@jiaoji/schema";
import { expect, it } from "vitest";
import { createLibreChatAgents, type RuntimeAgents } from "../src/librechat-agents";

function service() {
  const rows = new Map<string, { agentId: string; fingerprint: string }>();
  const store: RuntimeAgents = {
    get: async (ref) => rows.get(ref),
    async claim(ref, agentId, fingerprint) {
      rows.set(ref, { agentId, fingerprint });
      return agentId;
    },
    update: async (ref, agentId, fingerprint) => void rows.set(ref, { agentId, fingerprint }),
  };
  const send: typeof fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : input.toString();
    if (url.endsWith("/api/auth/login")) return Response.json({ token: randomUUID() });
    const settings = JSON.parse(String(init?.body)) as { tools: string[] };
    return Response.json({ id: randomUUID(), tools: settings.tools });
  };
  const manager = createLibreChatAgents({
    baseUrl: "https://workshop.example",
    email: "workshop@example.invalid",
    password: randomUUID(),
    store,
    fetch: send,
  });
  return { rows, manager };
}

it("不同活动的缺省助手以及同场找人和普通问答分开同步，不共用工具或补充说明", async () => {
  const { manager, rows } = service();
  const people: ResolvedAssistant = {
    ref: "preset:people",
    purpose: "people",
    event_id: randomUUID(),
    enabled: true,
    name: "工坊向导",
    customized: true,
    instructions: "纸桥工坊的活动。",
    skill: null,
    tools: ["match.find", "ui.ask_choice"],
  };
  const general: ResolvedAssistant = {
    ...people,
    purpose: "activity",
    tools: ["activity.schedule", "ui.ask_choice"],
  };
  const ids = await Promise.all([
    manager.ensure(people),
    manager.ensure(general),
    manager.ensure({ ...people, event_id: randomUUID() }),
  ]);
  expect(rows.size).toBe(3);
  expect(new Set(ids).size).toBe(3);
  expect(await manager.ensure(people)).toEqual(ids[0]);
  expect(await manager.ensure(general)).toEqual(ids[1]);
});
