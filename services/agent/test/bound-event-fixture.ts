import { createHash, randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import {
  ALL_TOOLS,
  TOOL_INTERNAL,
  capabilityOfTool,
  toMcpToolName,
  EVENT_CHAT_INTERNAL,
  DEFAULT_EVENT_SETTINGS,
  EMPTY_EVENT_INFO,
  EventKind,
  type OwnedEvent,
} from "@jiaoji/schema";
import { AppError, agentTool, createToolApi, type Delegation } from "@jiaoji/server";
import { internalGuard, internalHandler } from "@jiaoji/service-kit";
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
    del: async (key: string) => Number(keys.delete(key)),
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

const endpoints = {
  origin: "https://web.example.invalid",
  identityUrl: "https://identity.example.invalid",
  eventUrl: "https://event.example.invalid",
  fileUrl: "https://file.example.invalid",
  matchUrl: "https://match.example.invalid",
  profileUrl: "https://profile.example.invalid",
};
function workshop() {
  return {
    active: randomUUID(),
    admission: randomUUID(),
    other: randomUUID(),
    user: randomUUID(),
    token: "agent." + randomUUID(),
    ended: false,
    drafts: [] as string[],
    changes: [] as unknown[],
    accesses: [] as string[],
    parallel: false,
    text: "今天能一起搭桥吗？",
    apiSecret: randomUUID(),
    key: randomUUID(),
    organizer: false,
    deleting: false,
    previews: [] as unknown[],
    gateway: [] as Delegation[],
    received: [] as Delegation[],
    selected: [] as string[],
    modelCalls: 0,
    beforeTool: undefined as (() => void | Promise<void>) | undefined,
  };
}
type Workshop = ReturnType<typeof workshop>;
type Api = Awaited<ReturnType<typeof createAgentServiceApp>>["app"];

function agentCredentials(room: Workshop) {
  return {
    token: randomUUID(),
    callers: { agent: createHash("sha256").update(room.token.slice(6)).digest("hex") },
  };
}

function eventChat(room: Workshop) {
  const requireManager = (user: string, event: string) => {
    if (user !== room.user || event !== room.active || !room.organizer)
      throw new AppError("not_found", "活动不存在");
  };
  return internalHandler(
    EVENT_CHAT_INTERNAL,
    {
      async createChatDraft({ user_id }) {
        room.drafts.push(user_id);
        room.organizer = true;
        return { event_id: room.active };
      },
      async chatAccess({ user_id, event_id }) {
        room.accesses.push(event_id);
        requireManager(user_id, event_id);
        return {};
      },
      async chat(request) {
        room.changes.push(request);
        requireManager(request.user_id, request.event_id);
        return draft(room.active);
      },
    },
    internalGuard("event", "api", agentCredentials(room)),
  );
}

function draft(id: string): OwnedEvent {
  return {
    id,
    status: "draft",
    code: null,
    kind: EventKind.options[0]!,
    audience: "",
    join_policy: "open",
    people_visibility: "members",
    registration_paused: false,
    join_deadline: null,
    announcement: "",
    settings: DEFAULT_EVENT_SETTINGS,
    info: EMPTY_EVENT_INFO,
    member_count: 0,
    pending_count: 0,
    is_owner: true,
  };
}

const profileTools = ALL_TOOLS.filter(
  (tool) =>
    tool.namespace === "profile" ||
    [
      "ui.ask",
      "ui.confirm_facts",
      "ui.open_contact_settings",
      "ui.set_stage",
      "ui.show_preview",
    ].includes(tool.name),
);
const eventTools = ALL_TOOLS.filter((tool) => tool.namespace === "event");

function tools(room: Workshop) {
  const receive = async (owner: Delegation) => {
    room.received.push(owner);
    room.selected.push(owner.eventId ?? room.other);
    return { status: "empty", people: [] };
  };
  const registered = ALL_TOOLS.filter((tool) => {
    const capability = capabilityOfTool(tool.name);
    return capability?.name === "people.find" || tool.name === "match.event_info";
  });
  const provider = (module: "profile" | "event" | "match", list: typeof registered) =>
    internalHandler(
      TOOL_INTERNAL,
      createToolApi(list.map((tool) => agentTool(tool, receive))),
      internalGuard(module, "tools", agentCredentials(room)),
    );
  // 让错误的服务抢先报同名工具，验证派发依据的是配置中的真实服务地址。
  const match = provider("match", [...registered, ...profileTools, ...eventTools]);
  const profile = provider("profile", profileTools);
  const event = provider("event", eventTools);
  return async (url: URL, request: Request) => {
    const method = url.pathname.split("/").at(-1)!;
    if (request.redirect !== "error") throw Error("工具不得跟随重定向");
    if (url.origin === endpoints.profileUrl) return profile(method, request);
    if (url.origin === endpoints.eventUrl) return event(method, request);
    if (url.origin !== endpoints.matchUrl) throw Error("工具被送到错误的服务");
    if (method === "call") {
      const { owner } = TOOL_INTERNAL.call.input.parse(await request.clone().json());
      room.gateway.push(owner);
    }
    return match(method, request);
  };
}

async function activity(room: Workshop, request: Request, path: string) {
  const { user_id, event_id, verify_event } = (await request.json()) as {
    user_id?: string;
    event_id?: string;
    verify_event?: boolean;
  };
  if (path === "/internal/activity/enabledKinds") return Response.json({ kinds: [] });
  if (path === "/internal/signup/matchEvent" || path === "/internal/signup/currentEvent")
    return Response.json({ event_id: room.other });
  if (path !== "/internal/signup/standing") throw Error("意外的活动请求");
  if (user_id !== room.user || event_id !== room.active) return Response.json({ standing: null });
  const event = { id: room.active, admission_id: room.admission, ended: room.ended };
  return Response.json({
    standing: {
      role: room.organizer ? "organizer" : "member",
      participant: true,
      onsite: false,
      event: verify_event ? event : undefined,
    },
  });
}

async function profileResponse(room: Workshop, request: Request, path: string) {
  if (path === "/internal/profile/publishedUserIds")
    return Response.json({ ids: [room.user], public_ids: [] });
  if (path === "/internal/profile/interviewSelection") {
    const { event_id, user_id } = (await request.json()) as {
      event_id?: string;
      user_id: string;
    };
    const event =
      event_id === room.active && user_id === room.user
        ? { id: room.active, admission_id: room.admission, ended: room.ended }
        : null;
    return Response.json({ material_ids: [], event });
  }

  throw Error("意外的画像请求");
}

// 助手授权走正式实现。只替代其他进程，按目标地址、凭据和方法核对下游请求。
function mockServices(room: Workshop) {
  const provider = tools(room);
  const chat = eventChat(room);
  const transport: typeof fetch = async (url, init) => {
    const request = new Request(url, init);
    const target = new URL(request.url);
    const { origin, pathname: path } = target;
    if (request.headers.get("authorization") !== "Bearer " + room.token)
      throw Error("错误的调用凭据");
    if (path.startsWith("/internal/tools/")) return provider(target, request);
    if (origin === endpoints.eventUrl && path.startsWith("/internal/event/"))
      return chat(path.split("/").at(-1)!, request);
    if (origin === endpoints.eventUrl) return activity(room, request, path);
    if (origin === endpoints.identityUrl) {
      if (path === "/internal/identity/authenticate") return Response.json({ user_id: room.user });
      if (path === "/internal/identity/isDeleting") {
        const { user_id } = (await request.json()) as { user_id: string };
        return Response.json({ deleting: room.deleting || user_id !== room.user });
      }
    }
    if (origin === endpoints.fileUrl && path === "/internal/material/avatarImage") {
      room.previews.push(await request.json());
      return Response.json({
        base64: "no-image-in-chat",
        content_type: "image/webp",
        face_count: 1,
      });
    }
    if (origin === endpoints.profileUrl) return profileResponse(room, request, path);
    if (origin === endpoints.matchUrl && path === "/internal/match/sessionVisible")
      return Response.json({ visible: true });
    throw Error("意外的跨进程请求");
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
    await room.beforeTool?.();
    const [request] = await Promise.all([
      rpc(wire.parent_message_id),
      room.parallel ? rpc(wire.parent_message_id) : null,
    ]);
    const reply = (await request.json()) as { result: { isError: boolean } };
    const content = reply.result.isError ? "已拒绝" : "已调用";
    const data = JSON.stringify({ choices: [{ delta: { content } }] });
    return new Response(`data: ${data}\n\ndata: [DONE]\n`);
  };
  vi.stubGlobal("fetch", respond);
}

function agentDirectory() {
  const send: typeof fetch = async (url, init) => {
    const { hostname, pathname } = new URL(String(url));
    if (hostname !== "model.example.invalid") throw Error("意外的请求");
    if (pathname === "/api/auth/login") return Response.json({ token: randomUUID() });
    if (pathname === "/api/skills")
      return Response.json({ skills: [{ name: "jiaoji-people-finder", id: randomUUID() }] });
    if (!pathname.startsWith("/api/agents")) throw Error("意外的管理请求");
    const { tools } = JSON.parse(String(init?.body)) as { tools: string[] };
    return Response.json({ id: pathname.split("/")[3] ?? randomUUID(), tools });
  };
  vi.stubGlobal("fetch", send);
}

export async function boundWorkshop(db: Db, canConfigure = true) {
  const room = workshop();
  agentDirectory();
  const { app } = await createAgentServiceApp({
    db,
    token: room.token,
    callers: { api: createHash("sha256").update(room.apiSecret).digest("hex") },
    env: {
      LIBRECHAT_URL: "https://model.example.invalid",
      LIBRECHAT_API_KEY: randomUUID(),
      LIBRECHAT_ECHO_AGENT_ID: "workshop",
      LIBRECHAT_SERVICE_EMAIL: canConfigure ? "workshop@example.invalid" : undefined,
      LIBRECHAT_SERVICE_PASSWORD: randomUUID(),
      MCP_SERVICE_KEY: room.key,
      REDIS_URL: "redis://cache.invalid",
    },
    ...endpoints,
    toolUrls: [endpoints.matchUrl, endpoints.profileUrl, endpoints.eventUrl],
    fetch: mockServices(room),
  });
  async function ask(
    module: "people" | "activity" | "profile" | "event" | undefined,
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
      body: JSON.stringify({ text: room.text, module, event_id }),
    });
    return { id, body: await response.text(), status: response.status };
  }
  return { room, ask, app, origin: endpoints.origin };
}
