import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { encodeSse, Uuid } from "@jiaoji/schema";
import type { ResolvedAssistant, SseEvent } from "@jiaoji/schema";
import type { Db } from "@jiaoji/db";
import { stream } from "hono/streaming";
import { bodyLimit } from "hono/body-limit";
import { createClient } from "redis";
import type { Context, Hono } from "hono";
import { AppError } from "@jiaoji/server";
import { createUiTools } from "./ui";
import { sameSecret } from "@jiaoji/server";
import { createGateway, delegate, revoke } from "./gateway";
import type { AssistantApi } from "./gateway";
import type { ToolSource } from "@jiaoji/server";
import { createLibreChat } from "./librechat";
import { createLibreChatAgents } from "./librechat-agents";
import { isEventFactQuestion } from "./event-question";
import { AssistantOutputFilter, sanitizeAssistantOutput } from "./output";
import { redactContacts } from "@jiaoji/server";
import { appendEvent, eventsAfter, latestEventId, releaseTurn, turnLock } from "./replay";
import { createAgentStore, createRuntimeAgents } from "./store";

export type Authenticate = (request: Request) => Promise<string | null>;

/**
 * 一轮对话最长等多久。画像访谈一轮常带好几次工具调用，模型开着思考时慢的一轮能到两分钟：
 * 试跑里 244 轮有 13 轮在 115 秒被切断（用户看到“本轮未完成”）。锁要比这个久，否则上一轮还没收尾就能开下一轮。
 */
const TURN_TIMEOUT_MS = 240_000;
const TURN_LOCK_SECONDS = 270;

function cursor(c: Context) {
  const value = c.req.header("Last-Event-ID");
  if (value === undefined) return 0;
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new AppError("bad_request", "无效的 Last-Event-ID");
  }
  return Number(value);
}

export async function createAgentRuntime(
  db: Db,
  authenticate: Authenticate | undefined,
  env = process.env,
  tools: ToolSource = [],
  /** 助手服务。不传时找人对话不做能力授权：只用于测试和实验台 */
  assistants?: AssistantApi,
) {
  const { LIBRECHAT_URL, LIBRECHAT_API_KEY, LIBRECHAT_ECHO_AGENT_ID, MCP_SERVICE_KEY, REDIS_URL } =
    env;
  /**
   * 每种对话用自己的 Agent：办活动挂 jiaoji-event-planner Skill 和 event 工具；
   * 画像、找人先用通用助手（还没有正式的画像 Skill 和推荐工具）。哪个没配就沿用默认的。
   */
  const agentFor = (module: string | undefined, eventFacts = false) =>
    (module === "people" && eventFacts && env.LIBRECHAT_EVENT_FACT_AGENT_ID) ||
    (module === "event" && env.LIBRECHAT_EVENT_AGENT_ID) ||
    (module === "profile" && env.LIBRECHAT_PROFILE_AGENT_ID) ||
    (module === "people" && env.LIBRECHAT_PEOPLE_AGENT_ID) ||
    LIBRECHAT_ECHO_AGENT_ID!;
  if (
    !LIBRECHAT_URL ||
    !LIBRECHAT_API_KEY ||
    !LIBRECHAT_ECHO_AGENT_ID ||
    !MCP_SERVICE_KEY ||
    !REDIS_URL
  ) {
    return undefined;
  }
  const devUserId = Uuid.safeParse(env.JIAOJI_AGENT_DEV_USER_ID);
  const authenticateUser: Authenticate =
    authenticate ??
    (async (request) => {
      if (env.NODE_ENV === "production" || !devUserId.success || !env.JIAOJI_AGENT_DEV_TOKEN)
        return null;
      return sameSecret(
        request.headers.get("authorization") ?? undefined,
        `Bearer ${env.JIAOJI_AGENT_DEV_TOKEN}`,
      )
        ? devUserId.data
        : null;
    });
  const redis = createClient({
    url: REDIS_URL,
    disableOfflineQueue: true,
    socket: {
      connectTimeout: 5000,
      reconnectStrategy: (attempt) => (attempt < 5 ? 500 : false),
    },
  });
  redis.on("error", () => console.warn("Agent Redis 暂不可用"));
  await redis.connect();
  const store = createAgentStore(db);
  const callAgent = createLibreChat(LIBRECHAT_URL, LIBRECHAT_API_KEY);
  const { LIBRECHAT_SERVICE_EMAIL: email, LIBRECHAT_SERVICE_PASSWORD: password } = env;
  const ownAgents =
    email && password
      ? createLibreChatAgents({
          baseUrl: LIBRECHAT_URL,
          email,
          password,
          store: createRuntimeAgents(db),
          provider: env.LIBRECHAT_AGENT_PROVIDER || undefined,
          model: env.LIBRECHAT_AGENT_MODEL || undefined,
        })
      : undefined;
  /** 主办方改过配置的助手用它自己的 Agent，其余用部署时建好的 */
  async function agentOf(
    module: string | undefined,
    eventQuestion: boolean,
    assistant: ResolvedAssistant | undefined,
  ) {
    if (assistant?.customized) {
      if (ownAgents) return ownAgents.ensure(assistant);
      // 能力仍由助手服务拦着，只是名字和补充说明不起作用
      console.warn("没有配置 LIBRECHAT_SERVICE_EMAIL，主办方改过的助手暂时用默认 Agent");
    }
    return agentFor(module, eventQuestion);
  }
  // ui.* 只发前端指令，需要写事件流，所以在这里和 Redis 一起创建
  // 内容要读数据、由服务端生成的 ui 工具（ui.show_people 等）由各模块自己提供，这里只补通用的
  const uiTools = createUiTools(redis);
  const gateway = createGateway(
    redis,
    store,
    MCP_SERVICE_KEY,
    async () => {
      const own = typeof tools === "function" ? await tools() : tools;
      const provided = new Set(own.map((tool) => tool.definition.name));
      return [...own, ...uiTools.filter((tool) => !provided.has(tool.definition.name))];
    },
    assistants,
  );

  async function identify(c: Context) {
    const userId = await authenticateUser(c.req.raw);
    if (!userId) throw new AppError("unauthorized", "请先登录");
    const id = Uuid.safeParse(c.req.param("id"));
    if (!id.success) throw new AppError("bad_request", "无效的对话 ID");
    return { userId, id: id.data };
  }

  function eventStream(c: Context, id: string, after: number, until?: string) {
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

  async function runTurn(
    id: string,
    userId: string,
    runId: string,
    content: ReturnType<typeof redactContacts>,
    messageId: string,
    module?: string,
    assistant?: ResolvedAssistant,
  ) {
    let seq: number | undefined;
    let answer = "";
    let finish: Extract<SseEvent, { type: "message.done" }>["data"]["finish_reason"] = "stop";
    try {
      const eventQuestion =
        module === "people" &&
        isEventFactQuestion(content.text) &&
        (!assistant || assistant.tools.includes("match.event_info"));
      const agentId = await agentOf(module, eventQuestion, assistant);
      const turn = await store.begin({
        conversationId: id,
        runId,
        messageId: randomUUID(),
        model: agentId,
        content: content.text,
      });
      seq = turn.seq;
      await appendEvent(redis, id, {
        type: "message.started",
        data: { message_id: messageId, role: "assistant", run_id: runId },
      });
      if (content.items.length) {
        await appendEvent(redis, id, {
          type: "ui.directive",
          data: {
            directive_id: randomUUID(),
            tool: "ui.save_contact_prompt",
            args: { items: content.items },
          },
        });
      }
      await delegate(redis, runId, {
        userId,
        conversationId: id,
        turn: seq,
        ...(assistant ? { assistant: { ref: assistant.ref, event_id: assistant.event_id } } : {}),
      });
      const output = new AssistantOutputFilter();
      const emit = async (text: string) => {
        const visible = output.push(text);
        if (!visible) return;
        answer += visible;
        await appendEvent(redis, id, {
          type: "message.delta",
          data: { message_id: messageId, delta: visible },
        });
      };
      const messages = [
        ...(eventQuestion
          ? [
              {
                role: "system" as const,
                content:
                  "当前用户询问的是本场活动的事实。必须先调用 match_event_info_mcp_jiaoji-match，拿到工具返回后再用中文简短回答。不得用 match.find、match.browse 或记忆代替。工具失败时，明确说明查询失败，不得编造或声称没有工具。",
              },
            ]
          : []),
        ...turn.context,
        { role: "user" as const, content: content.text },
      ];
      for await (const delta of callAgent(
        agentId,
        runId,
        messages,
        AbortSignal.timeout(TURN_TIMEOUT_MS),
      )) {
        if (delta.text) await emit(delta.text);
        if (delta.finish) finish = delta.finish;
      }
      const tail = output.flush();
      if (tail) {
        answer += tail;
        await appendEvent(redis, id, {
          type: "message.delta",
          data: { message_id: messageId, delta: tail },
        });
      }
      if (!answer.trim() && module === "profile") {
        answer = "我们继续聊刚才的话题。你可以直接告诉我你的想法。";
        await appendEvent(redis, id, {
          type: "message.delta",
          data: { message_id: messageId, delta: answer },
        });
      }
    } catch (error) {
      console.warn("Agent 本轮执行失败", error instanceof Error ? error.message : "未知错误");
      finish = "error";
    } finally {
      await revoke(redis, runId).catch(() => undefined);
      try {
        if (seq !== undefined) {
          await store.finish({
            conversationId: id,
            runId,
            messageId,
            seq: seq + 1,
            content: redactContacts(sanitizeAssistantOutput(answer)).text,
            status: finish === "error" ? "failed" : "completed",
          });
        }
      } catch {
        finish = "error";
      }
      try {
        if (finish === "error") {
          await appendEvent(redis, id, {
            type: "run.error",
            data: { code: "upstream_failed", message: "本轮对话未完成，请重试", retryable: true },
          });
        }
        await appendEvent(redis, id, {
          type: "message.done",
          data: { message_id: messageId, finish_reason: finish },
        });
      } finally {
        await releaseTurn(redis, id, runId);
      }
    }
  }

  function register(api: Hono) {
    api.delete("/conversations/:id", async (c) => {
      const { userId, id } = await identify(c);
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
    api.post("/conversations/:id/turns", async (c) => {
      const { userId, id } = await identify(c);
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
      if (!(await redis.set(turnLock(id), runId, { NX: true, EX: TURN_LOCK_SECONDS }))) {
        throw new AppError("conflict", "此对话已有一轮正在运行");
      }
      let after: number;
      try {
        after = requestedCursor ?? (await latestEventId(redis, id));
      } catch (error) {
        await releaseTurn(redis, id, runId);
        throw error;
      }
      void runTurn(id, userId, runId, redactContacts(value), messageId, module, assistant).catch(
        () => {
          console.warn("Agent 本轮状态写入失败");
        },
      );
      return eventStream(c, id, after, messageId);
    });
    api.get("/conversations/:id/stream", async (c) => {
      const { userId, id } = await identify(c);
      if ((await store.owner(id)) !== userId) throw new AppError("not_found", "找不到此对话");
      return eventStream(c, id, cursor(c));
    });
  }
  return { register, gateway, close: () => redis.quit() };
}
