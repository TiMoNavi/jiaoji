import { setTimeout as wait } from "node:timers/promises";
import { encodeSse, Uuid, type SseEvent } from "@jiaoji/schema";
import { stream } from "hono/streaming";
import { bodyLimit } from "hono/body-limit";
import type { Context, Hono } from "hono";
import { AppError, redactContacts } from "@jiaoji/server";
import { randomUUID } from "node:crypto";
import type { AssistantApi } from "./gateway";
import type { ProfileSelection } from "./interview-materials";
import {
  eventsAfter,
  latestEventId,
  releaseTurn,
  retiredKey,
  turnLock,
  type Redis,
} from "./replay";
import { runTurn, type TurnRuntime } from "./turn";
import { failureSummary } from "./librechat-failure";
import type { MatchReview } from "./people-check";
import { readChart } from "./skill-charts";
import { reviewSession, streamFailure, submitSession, type Recheck } from "./session";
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
  return { userId, id: id.data, account: () => authenticateUser(c.req.raw) };
}

function streamHeaders(c: Context) {
  c.header("Content-Type", "text/event-stream; charset=utf-8");
  c.header("Cache-Control", "private, no-store, no-transform");
  c.header("X-Accel-Buffering", "no");
}

// 同一批复验过的事件一次写完，避免慢连接在逐条发送之间滞留过期内容。
function encodeBatch(events: SseEvent[], until?: string) {
  const stop = events.findIndex(
    (event) => event.type === "message.done" && event.data.message_id === until,
  );
  const batch = stop < 0 ? events : events.slice(0, stop + 1);
  return { text: batch.map(encodeSse).join(""), last: batch.at(-1)!.id, done: stop >= 0 };
}

function interrupted(last: () => number): NonNullable<Parameters<typeof stream>[2]> {
  return async (_error, output) => {
    if (output.aborted) return;
    const data = {
      code: "unavailable",
      message: "这段对话暂时无法读取，请重新打开",
      retryable: true,
    };
    // 旧卡片或缓存格式错误时不把原始内容交给日志或页面。
    await output.write(encodeSse({ id: last(), type: "run.error", data }));
  };
}

async function finished(redis: Redis, id: string, after: number) {
  if (await redis.exists(turnLock(id))) return false;
  // 解锁恰好发生在上次读取后时，仍需发完最后一批。
  return !(await eventsAfter(redis, id, after)).length;
}

function eventStream(
  redis: Redis,
  c: Context,
  id: string,
  after: number,
  recheck?: Recheck,
  until?: string,
) {
  streamHeaders(c);
  const send: Parameters<typeof stream>[1] = async (output) => {
    let nextHeartbeat = Date.now() + 15_000;
    while (!output.aborted) {
      const events = await eventsAfter(redis, id, after);
      if (recheck && (events.length || Date.now() >= nextHeartbeat)) {
        const failure = await streamFailure(recheck, events);
        if (failure) {
          await output.write(encodeSse({ id: after, type: "run.error", data: failure }));
          return;
        }
      }
      if (events.length) {
        const batch = encodeBatch(events, until);
        await output.write(batch.text);
        after = batch.last;
        if (batch.done) return;
      }
      if (events.length === 128) continue;
      if (await finished(redis, id, after)) return;
      if (Date.now() >= nextHeartbeat) {
        await output.write(": ping\n\n");
        nextHeartbeat = Date.now() + 15_000;
      }
      await wait(150);
    }
  };
  const onError = interrupted(() => after);
  return stream(c, send, onError);
}

async function readTurn(c: Context) {
  const body: unknown = await c.req.json().catch(() => null);
  const value = body && typeof body === "object" && "text" in body ? body.text : null;
  if (typeof value !== "string" || !value.trim() || value.length > 8000) {
    throw new AppError("validation_failed", "请输入 1 至 8000 字符的消息");
  }
  const requestedCursor = c.req.header("Last-Event-ID") === undefined ? undefined : cursor(c);
  const asked = body && typeof body === "object" && "module" in body ? body.module : undefined;
  if (
    asked !== undefined &&
    asked !== "profile" &&
    asked !== "event" &&
    asked !== "people" &&
    asked !== "activity"
  ) {
    throw new AppError("validation_failed", "请选择画像、办活动或活动助手");
  }
  const eventId =
    body && typeof body === "object" && "event_id" in body ? body.event_id : undefined;
  const parsed = Uuid.optional().safeParse(eventId);
  if (!parsed.success) throw new AppError("validation_failed", "活动编号有误，请回活动重新打开");
  return { value, requestedCursor, asked, expectedEventId: parsed.data } as const;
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
  matches?: MatchReview,
  profiles?: ProfileSelection,
) {
  const { store, redis } = runtime;
  const { userId, id, account } = await identify(c, authenticate);
  const { value, requestedCursor, asked, expectedEventId } = await readTurn(c);
  if (await redis.exists(retiredKey(id))) throw new AppError("not_found", "对话已清理，请新建对话");
  const session = await submitSession(
    { store, assistants, matches, profiles, id, userId, account, expectedEventId },
    asked,
  );
  const runId = randomUUID();
  const messageId = randomUUID();
  const after = await lockTurn(redis, id, runId, requestedCursor);
  void runTurn(runtime, {
    id,
    userId,
    runId,
    content: redactContacts(value),
    messageId,
    ...session,
  }).catch((error) => {
    console.warn("Agent 本轮状态写入失败（" + failureSummary(error) + "）");
  });
  return eventStream(redis, c, id, after, session.recheck, messageId);
}

const limitTurn = bodyLimit({
  maxSize: 64 * 1024,
  onError: () => {
    throw new AppError("payload_too_large", "对话请求体超出限制");
  },
});

export function conversationRoutes(
  runtime: TurnRuntime,
  authenticate: Authenticate,
  assistants?: AssistantApi,
  matches?: MatchReview,
  profiles?: ProfileSelection,
) {
  const { store, redis } = runtime;
  const review = async (c: Context) =>
    reviewSession({ store, assistants, matches, profiles, ...(await identify(c, authenticate)) });
  return function register(api: Hono) {
    api.use("/conversations/:id/*", async (c, next) => {
      c.header("Cache-Control", "private, no-store");
      await next();
    });
    api.get("/conversations/:id/access", async (c) => {
      const session = await review(c);
      if (!session) throw new AppError("not_found", "找不到此对话");
      return c.json(await session.access());
    });
    api.post("/conversations/:id/skills", limitTurn, async (c) => {
      const viewer = await identify(c, authenticate);
      const body: unknown = await c.req.json().catch(() => null);
      return c.json(await readChart({ store, assistants, matches, ...viewer }, redis, body));
    });
    api.delete("/conversations/:id", async (c) => {
      const { userId, id } = await identify(c, authenticate);
      if (!(await store.remove(id, userId))) throw new AppError("not_found", "找不到此对话");
      return c.body(null, 204);
    });
    api.use("/conversations/:id/turns", limitTurn);
    api.post("/conversations/:id/turns", (c) =>
      submit(c, runtime, authenticate, assistants, matches, profiles),
    );
    api.get("/conversations/:id/stream", async (c) => {
      const session = await review(c);
      return eventStream(redis, c, c.req.param("id"), cursor(c), session?.recheck);
    });
  };
}
