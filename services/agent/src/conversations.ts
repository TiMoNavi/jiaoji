import { setTimeout as wait } from "node:timers/promises";
import { encodeSse, Uuid } from "@jiaoji/schema";
import { stream } from "hono/streaming";
import { bodyLimit } from "hono/body-limit";
import type { Context, Hono } from "hono";
import { AppError, redactContacts } from "@jiaoji/server";
import { randomUUID } from "node:crypto";
import type { AssistantApi } from "./gateway";
import { eventsAfter, latestEventId, releaseTurn, turnLock, type Redis } from "./replay";
import { runTurn, type TurnRuntime } from "./turn";
export type Authenticate = (request: Request) => Promise<string | null>;

// 对话锁需要比 turn.ts 里的模型超时时间更长。
const TURN_LOCK_SECONDS = 270;

function cursor(c: Context) {
  const value = c.req.header("Last-Event-ID");
  if (value === undefined) return 0;
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new AppError("bad_request", "无效的 Last-Event-ID");
  }
  return Number(value);
}

async function identify(c: Context, authenticateUser: Authenticate) {
  const userId = await authenticateUser(c.req.raw);
  if (!userId) throw new AppError("unauthorized", "请先登录");
  const id = Uuid.safeParse(c.req.param("id"));
  if (!id.success) throw new AppError("bad_request", "无效的对话 ID");
  return { userId, id: id.data };
}

function eventStream(redis: Redis, c: Context, id: string, after: number, until?: string) {
  c.header("Content-Type", "text/event-stream; charset=utf-8");
  c.header("Cache-Control", "no-cache, no-transform");
  c.header("X-Accel-Buffering", "no");
  return stream(c, async (output) => {
    let nextHeartbeat = Date.now() + 15_000;
    while (!output.aborted) {
      const events = await eventsAfter(redis, id, after);
      for (const event of events) {
        await output.write(encodeSse(event));
        after = event.id;
        if (until && event.type === "message.done" && event.data.message_id === until) return;
      }
      if (events.length === 128) continue;
      if (!(await redis.exists(turnLock(id)))) {
        const tail = await eventsAfter(redis, id, after);
        if (tail.length) continue;
        return;
      }
      if (Date.now() >= nextHeartbeat) {
        await output.write(": ping\n\n");
        nextHeartbeat = Date.now() + 15_000;
      }
      await wait(150);
    }
  });
}

async function readTurn(c: Context) {
  const body: unknown = await c.req.json().catch(() => null);
  const value = body && typeof body === "object" && "text" in body ? body.text : null;
  if (typeof value !== "string" || !value.trim() || value.length > 8000) {
    throw new AppError("validation_failed", "请输入 1 至 8000 字符的消息");
  }
  const requestedCursor = c.req.header("Last-Event-ID") === undefined ? undefined : cursor(c);
  const asked = body && typeof body === "object" && "module" in body ? body.module : undefined;
  if (asked !== undefined && asked !== "profile" && asked !== "event" && asked !== "people") {
    throw new AppError("validation_failed", "module 只能是 profile、event 或 people");
  }
  return { value, requestedCursor, asked } as const;
}

async function lockTurn(
  redis: Redis,
  id: string,
  runId: string,
  requestedCursor: number | undefined,
) {
  if (!(await redis.set(turnLock(id), runId, { NX: true, EX: TURN_LOCK_SECONDS }))) {
    throw new AppError("conflict", "此对话已有一轮正在运行");
  }

  try {
    return requestedCursor ?? (await latestEventId(redis, id));
  } catch (error) {
    await releaseTurn(redis, id, runId);
    throw error;
  }
}

async function submit(
  c: Context,
  runtime: TurnRuntime,
  authenticate: Authenticate,
  assistants?: AssistantApi,
) {
  const { store, redis } = runtime;
  const { userId, id } = await identify(c, authenticate);
  const { value, requestedCursor, asked } = await readTurn(c);
  await store.create(id, userId, asked);
  if ((await store.owner(id)) !== userId) throw new AppError("not_found", "找不到此对话");
  const module = await store.module(id);
  const assistant =
    module === "people" && assistants
      ? (await assistants.resolve({ user_id: userId, preset: "people" })).assistant
      : undefined;
  if (assistant && !assistant.enabled) {
    throw new AppError("forbidden", "主办方没有开启这个助手");
  }
  const runId = randomUUID();
  const messageId = randomUUID();
  const after = await lockTurn(redis, id, runId, requestedCursor);
  void runTurn(runtime, {
    id,
    userId,
    runId,
    content: redactContacts(value),
    messageId,
    module,
    assistant,
  }).catch(() => {
    console.warn("Agent 本轮状态写入失败");
  });
  return eventStream(redis, c, id, after, messageId);
}

export function conversationRoutes(
  runtime: TurnRuntime,
  authenticate: Authenticate,
  assistants?: AssistantApi,
) {
  const { store, redis } = runtime;
  return function register(api: Hono) {
    api.delete("/conversations/:id", async (c) => {
      const { userId, id } = await identify(c, authenticate);
      if (!(await store.remove(id, userId))) throw new AppError("not_found", "找不到此对话");
      return c.body(null, 204);
    });
    api.use(
      "/conversations/:id/turns",
      bodyLimit({
        maxSize: 64 * 1024,
        onError: () => {
          throw new AppError("payload_too_large", "对话请求体超出限制");
        },
      }),
    );
    api.post("/conversations/:id/turns", (c) => submit(c, runtime, authenticate, assistants));
    api.get("/conversations/:id/stream", async (c) => {
      const { userId, id } = await identify(c, authenticate);
      if ((await store.owner(id)) !== userId) throw new AppError("not_found", "找不到此对话");
      return eventStream(redis, c, id, cursor(c));
    });
  };
}
