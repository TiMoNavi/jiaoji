import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import {
  ASSISTANT_INTERNAL,
  TOOL_INTERNAL,
  matchEventInfo,
  matchFind,
  profileGetContext,
  toMcpToolName,
  type InternalApi,
} from "@jiaoji/schema";
import { agentTool, createToolApi, remoteTools, type Delegation } from "@jiaoji/server";
import { internalClient, internalHandler } from "@jiaoji/service-kit";
import { vi } from "vitest";
import { createAgentServiceApp } from "../src/main";
import { applyTurn } from "./retention-turn";

export function memoryRedis() {
  const keys = new Map<string, string>();
  const events = new Map<string, string[]>();
  return {
    on: vi.fn(),
    connect: vi.fn(),
    quit: vi.fn(),
    get: async (key: string) => keys.get(key),
    exists: async (key: string) => keys.has(key),
    del: async (key: string) => keys.delete(key),
    async set(key: string, value: string, options: { NX?: boolean }) {
      if (options.NX && keys.has(key)) return null;
      keys.set(key, value);
      return "OK";
    },
    async eval(_script: string, input: { keys: string[]; arguments: string[] }) {
      const [key, stream] = input.keys;
      const value = input.arguments[0]!;
      if (input.keys.length < 4) return applyTurn(keys, input.keys, input.arguments);
      const messages = events.get(stream!) ?? [];
      const seq = messages.push(value);
      keys.set(key!, String(seq));
      events.set(stream!, messages);
      return seq;
    },
    async xRange(key: string, start: string) {
      const after = Number(start.slice(1).split("-")[0]);
      return (events.get(key) ?? []).slice(after, after + 128).map((event, index) => ({
        id: `${after + index + 1}-0`,
        message: { event },
      }));
    },
  };
}

const toolUrl = "https://tools.example.invalid";
function workshop() {
  return {
    active: randomUUID(),
    admission: randomUUID(),
    other: randomUUID(),
    user: randomUUID(),
    token: randomUUID(),
    key: randomUUID(),
    gateway: [] as Delegation[],
    received: [] as Delegation[],
    selected: [] as string[],
    modelCalls: 0,
    beforeTool: undefined as (() => void) | undefined,
  };
}
type Workshop = ReturnType<typeof workshop>;
type Api = Awaited<ReturnType<typeof createAgentServiceApp>>["app"];

function tools(room: Workshop) {
  const receive = async (owner: Delegation) => {
    room.received.push(owner);
    room.selected.push(owner.eventId ?? room.other);
    return { status: "empty", people: [] };
  };
  const registered = [matchFind, matchEventInfo, profileGetContext].map((tool) =>
    agentTool(tool, receive),
  );
  return internalHandler(TOOL_INTERNAL, createToolApi(registered), room.token);
}

// 模拟助手只按已核准的活动转发；两次 HTTP 序列化、契约校验、远程工具和卡片封装均走正式实现。
function assistants(room: Workshop, provider: typeof fetch) {
  const remote = remoteTools([
    internalClient("tools", TOOL_INTERNAL, { url: toolUrl, token: room.token, fetch: provider }),
  ]);
  const service: InternalApi<typeof ASSISTANT_INTERNAL> = {
    async resolve({ purpose, event_id }) {
      return {
        assistant: {
          purpose,
          event_id: event_id ? room.active : room.other,
          selected_event: event_id ? true : undefined,
          ref: "preset:people",
          enabled: true,
          reviewable: true,
          revision: "1:people.find",
          name: "纸桥问答",
          instructions: "",
          skill: null,
          customized: false,
          tools: ["match.find", "match.event_info"],
        },
      };
    },
    async call({ owner, event_id, namespace, name, input, selected_event, revision }) {
      if (!selected_event || revision !== "1:people.find") throw Error("本次场次授权遗漏");
      if (event_id !== room.active) throw new Error("换场后不应再查旧会话");
      room.gateway.push(owner);
      const result = await createToolApi(await remote()).call({ owner, namespace, name, input });
      return { denied: null, ...result };
    },
    async matchEnabled() {
      throw new Error("本次不读取首页");
    },
  };
  return internalHandler(ASSISTANT_INTERNAL, service, room.token);
}

function mockServices(room: Workshop) {
  const provider = tools(room);
  const fetchTool: typeof fetch = async (url, init) => {
    const request = new Request(url, init);
    const path = new URL(request.url).pathname;
    if (!path.startsWith("/internal/tools/")) throw new Error("意外的工具调用");
    return provider(path.split("/").at(-1)!, request);
  };
  const assistant = assistants(room, fetchTool);
  const transport: typeof fetch = async (url, init) => {
    const request = new Request(url, init);
    const path = new URL(request.url).pathname;
    if (path === "/internal/identity/authenticate") return Response.json({ user_id: room.user });
    if (path === "/internal/profile/interviewSelection") {
      const { event_id, user_id } = (await request.json()) as {
        event_id?: string;
        user_id: string;
      };
      const event =
        event_id === room.active && user_id === room.user
          ? { id: room.active, admission_id: room.admission, ended: false }
          : null;
      return Response.json({ material_ids: [], event });
    }
    if (path === "/internal/match/sessionVisible") return Response.json({ visible: true });
    if (path.startsWith("/internal/assistant/")) return assistant(path.split("/").at(-1)!, request);
    return fetchTool(url, init);
  };
  return transport;
}

function modelRequest(app: Api, room: Workshop, tool: string, input: unknown) {
  const rpc = async (runId: string) =>
    app.request("/mcp/" + tool.split(".")[0], {
      method: "POST",
      headers: {
        authorization: "Bearer " + room.key,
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
  const respond: typeof fetch = async (url, init) => {
    if (new URL(String(url)).hostname !== "model.example.invalid") throw new Error("意外的请求");
    room.modelCalls++;
    const wire = JSON.parse(String(init?.body)) as { parent_message_id: string };
    room.beforeTool?.();
    const request = await rpc(wire.parent_message_id);
    const reply = (await request.json()) as { result: { isError: boolean } };
    const content = reply.result.isError ? "已拒绝" : "已调用";
    const data = JSON.stringify({ choices: [{ delta: { content } }] });
    return new Response(`data: ${data}\n\ndata: [DONE]\n`);
  };
  vi.stubGlobal("fetch", respond);
}

export async function boundWorkshop(db: Db) {
  const room = workshop();
  const { app } = await createAgentServiceApp({
    db,
    token: room.token,
    env: {
      LIBRECHAT_URL: "https://model.example.invalid",
      LIBRECHAT_API_KEY: randomUUID(),
      LIBRECHAT_ECHO_AGENT_ID: "workshop",
      MCP_SERVICE_KEY: room.key,
      REDIS_URL: "redis://cache.invalid",
    },
    identityUrl: "https://identity.example.invalid",
    assistantUrl: "https://assistant.example.invalid",
    matchUrl: "https://match.example.invalid",
    profileUrl: "https://profile.example.invalid",
    toolUrls: [toolUrl],
    fetch: mockServices(room),
  });
  async function ask(
    module: "people" | "activity" | "profile" | undefined,
    tool: string,
    input: unknown,
    id: string = randomUUID(),
    selected?: string,
  ) {
    modelRequest(app, room, tool, input);
    const event_id =
      selected ?? (module === "people" || module === "activity" ? room.active : undefined);
    const response = await app.request("/api/conversations/" + id + "/turns", {
      method: "POST",
      headers: { cookie: "fixture=paper", "content-type": "application/json" },
      body: JSON.stringify({ text: "今天能一起搭桥吗？", module, event_id }),
    });
    return { id, body: await response.text(), status: response.status };
  }
  return { room, ask };
}
