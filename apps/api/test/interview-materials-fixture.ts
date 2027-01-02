import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { vi } from "vitest";
import type { Db } from "@jiaoji/db";
import { conversations } from "@jiaoji/agent/db";
import { createAgentServiceApp } from "@jiaoji/agent/main";
import { delegate } from "@jiaoji/agent/gateway";
import { createMaterialAgentTools } from "@jiaoji/material";
import { builderSessions } from "@jiaoji/profile/db";
import { PROFILE_INTERNAL, TOOL_INTERNAL, type MaterialSummary } from "@jiaoji/schema";
import { internalHandler } from "@jiaoji/service-kit";
import { createToolApi } from "@jiaoji/server";
import { createProfileApi } from "./support/local/profile";

const entries = new Map<string, string>();
let seq = 0;
export const cache = {
  on: vi.fn(),
  connect: vi.fn(),
  quit: vi.fn(),
  get: async (key: string) => entries.get(key),
  set: async (key: string, value: string) => entries.set(key, value),
  eval: async () => ++seq,
};

function sample(kind: MaterialSummary["kind"], title: string, url?: string): MaterialSummary {
  return {
    id: randomUUID(),
    kind,
    title,
    url,
    status: "ready",
    created_at: new Date(0).toISOString(),
  };
}

export const resume = sample("file", "雨天骑行简历");
export const link = sample("link", "海岸地图", "https://walk.example.invalid/coast");
export const photo = sample("photo", "蓝外套");
export const second = sample("file", "未选社团纪要");

function options() {
  return {
    userId: randomUUID(),
    conversationId: randomUUID(),
    key: randomUUID(),
    token: randomUUID(),
    items: [resume, link, photo, second],
    calls: [] as string[],
    after: undefined as undefined | ((name: string) => Promise<void>),
    linkId: link.id,
    failed: false,
  };
}
type Room = ReturnType<typeof options>;

function answer(room: Room, name: string, input: unknown) {
  const { id, purpose } = input as { id: string; purpose: string };
  if (name === "material.list") return { items: room.items };
  if (name === "material.read")
    return {
      id,
      title: room.items.find((item) => item.id === id)?.title,
      total_chunks: 1,
      chunks: [{ seq: 0, locator: {}, text: "合同路线原文" }],
      redactions: [],
      next: null,
    };
  if (name === "material.describe_photo")
    return {
      id,
      caption: "蓝外套",
      alt: "蓝外套",
      suggested_blocks: [],
      focus: "50% 35%",
      face_count: 1,
      others_in_frame: false,
      moderation: "pass",
    };
  const common = { ok: true, purpose, url: link.url, title: link.title, platform: "web" };
  if (purpose === "preview") return { ...common, description: "路径预览", cover: null };
  return {
    ...common,
    summary: "路径原文",
    verification: "submitted",
    material_id: room.linkId,
    snapshot_id: "copy",
    points: [],
  };
}

async function avatarImage(room: Room, request: Request) {
  const { user_id, id } = (await request.json()) as { user_id: string; id: string };
  if (user_id !== room.userId || id !== photo.id) throw new Error("请使用本人的照片");
  await room.after?.("material.request_avatar");
  return Response.json({
    base64: "",
    content_type: "image/webp",
    filename: "蓝外套.webp",
    description: "蓝外套",
    face_count: 1,
  });
}

function services(db: Db, room: Room) {
  const profile = internalHandler(PROFILE_INTERNAL, createProfileApi(db), room.token);
  const materials = createMaterialAgentTools({
    async tool({ name, input, user_id }) {
      if (user_id !== room.userId) throw new Error("只能读本人的资料");
      room.calls.push(name);
      const output = answer(room, name, input);
      await room.after?.(name);
      return { output };
    },
  });
  const tools = internalHandler(TOOL_INTERNAL, createToolApi(materials), room.token);
  const fetch: typeof globalThis.fetch = async (url, init) => {
    const request = new Request(url, init);
    const path = new URL(request.url).pathname;
    const method = path.split("/").at(-1)!;
    if (path === "/internal/material/avatarImage") return avatarImage(room, request);
    if (path === "/internal/identity/isDeleting") {
      const input = (await request.json()) as { user_id: string };
      if (input.user_id === room.userId) return Response.json({ deleting: false });
    }
    if (path.startsWith("/internal/tools/")) return tools(method, request);
    if (path.startsWith("/internal/profile/") && !room.failed) return profile(method, request);
    return new Response("不可用", { status: 503 });
  };
  return fetch;
}

async function runtime(db: Db, room: Room, configured: boolean) {
  const fileUrl = "https://file.example.invalid";
  return createAgentServiceApp({
    db,
    token: room.token,
    env: {
      LIBRECHAT_URL: "https://model.example.invalid",
      LIBRECHAT_API_KEY: randomUUID(),
      LIBRECHAT_ECHO_AGENT_ID: "map",
      MCP_SERVICE_KEY: room.key,
      REDIS_URL: "mock://memory",
    },
    identityUrl: "https://identity.example.invalid",
    origin: "https://interview.example.invalid",
    fileUrl,
    eventUrl: "https://event.example.invalid",
    profileUrl: configured ? "https://profile.example.invalid" : undefined,
    toolUrls: [fileUrl],
    fetch: services(db, room),
  });
}

function caller(app: Awaited<ReturnType<typeof runtime>>["app"], key: string, runId: string) {
  return async (name: string, input: unknown = {}) => {
    const response = await app.request("/mcp/material", {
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
        params: { name: "material_" + name, arguments: input },
      }),
    });
    const { result } = (await response.json()) as {
      result: { isError: boolean; content: [{ text: string }] };
    };
    return { blocked: result.isError, text: result.content[0].text };
  };
}

// 内存数据库、合成材料和本地拦截的 HTTP。授权、序列化、跨进程工具调用和网关均走正式实现。
export async function interview(db: Db, configured = true) {
  const room = options();
  const { userId, conversationId } = room;
  const runId = randomUUID();
  await db.insert(conversations).values({ id: conversationId, userId, module: "profile" });
  const select = async (...materialIds: string[]) => {
    const firstStep = { materialIds };
    await db
      .insert(builderSessions)
      .values({ userId, firstStep })
      .onConflictDoUpdate({ target: builderSessions.userId, set: { firstStep } });
  };
  const change = async (value: Partial<typeof conversations.$inferInsert>) => {
    await db.update(conversations).set(value).where(eq(conversations.id, conversationId));
  };
  const turn = (turn: number) => delegate(cache as never, runId, { userId, conversationId, turn });
  await turn(1);
  const { app, close } = await runtime(db, room, configured);
  return { room, select, change, turn, call: caller(app, room.key, runId), close };
}
