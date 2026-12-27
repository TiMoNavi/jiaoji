import { randomUUID } from "node:crypto";
import type { ResolvedAssistant, SseEvent } from "@jiaoji/schema";
import type { AgentMessage, createLibreChat } from "./librechat";
import type { createAgentStore } from "./store";
import { delegateCurrentTurn, revoke } from "./gateway";
import { appendEvent, releaseTurn, turnLock, type Redis } from "./replay";
import { isEventFactQuestion } from "./event-question";
import { AssistantOutputFilter, sanitizeAssistantOutput } from "./output";
import { redactContacts } from "@jiaoji/server";

/**
 * 一轮对话最长等多久。画像访谈一轮常带好几次工具调用，模型开着思考时慢的一轮能到两分钟：
 * 试跑里 244 轮有 13 轮在 115 秒被切断（用户看到“本轮未完成”）。锁要比这个久，否则上一轮还没收尾就能开下一轮。
 */
const TURN_TIMEOUT_MS = 240_000;

export interface TurnRuntime {
  redis: Redis;
  store: ReturnType<typeof createAgentStore>;
  callAgent: ReturnType<typeof createLibreChat>;
  agentOf: (
    module: string | undefined,
    eventQuestion: boolean,
    assistant: ResolvedAssistant | undefined,
  ) => Promise<string>;
}

interface Turn {
  id: string;
  userId: string;
  runId: string;
  messageId: string;
  content: ReturnType<typeof redactContacts>;
  module?: string;
  assistant?: ResolvedAssistant;
  interviewAdmission?: string;
  recheck?: () => Promise<ResolvedAssistant | void>;
}

interface Progress {
  seq?: number;
  answer: string;
  finish: Extract<SseEvent, { type: "message.done" }>["data"]["finish_reason"];
}

function messagesFor(
  eventQuestion: boolean,
  context: AgentMessage[],
  content: Turn["content"],
  module?: string,
): AgentMessage[] {
  return [
    ...(module === "activity"
      ? [
          {
            role: "system" as const,
            content: "只回答本场开放的活动问题，不能找人、代发、确认或承诺已经完成操作。",
          },
        ]
      : []),
    ...(eventQuestion
      ? [
          {
            role: "system" as const,
            content:
              "当前用户询问的是本场活动的事实。必须先调用 match_event_info_mcp_jiaoji-match，拿到工具返回后再用中文简短回答。不得用 match.find、match.browse 或记忆代替。工具失败时，明确说明查询失败，不得编造或声称没有工具。",
          },
        ]
      : []),
    ...context,
    { role: "user" as const, content: content.text },
  ];
}

async function announce(redis: Redis, { id, messageId, runId, content }: Turn) {
  await appendEvent(
    redis,
    id,
    {
      type: "message.started",
      data: { message_id: messageId, role: "assistant", run_id: runId },
    },
    runId,
  );
  if (content.items.length) {
    await appendEvent(
      redis,
      id,
      {
        type: "ui.directive",
        data: {
          directive_id: randomUUID(),
          tool: "ui.save_contact_prompt",
          args: { items: content.items },
        },
      },
      runId,
    );
  }
}

function grantTools(
  redis: Redis,
  { id, userId, runId, assistant, interviewAdmission }: Turn,
  seq: number,
) {
  return delegateCurrentTurn(redis, runId, {
    userId,
    conversationId: id,
    turn: seq,
    ...(interviewAdmission ? { interviewAdmission } : {}),
    ...(assistant
      ? {
          assistant: {
            ref: assistant.ref,
            event_id: assistant.event_id,
            purpose: assistant.purpose,
            ...(assistant.selected_event
              ? { selected_event: true, revision: assistant.revision }
              : {}),
          },
        }
      : {}),
  });
}

async function startTurn(
  { redis, store, agentOf }: TurnRuntime,
  request: Turn,
  progress: Progress,
) {
  const { id, runId, module, assistant, content } = request;
  const eventQuestion =
    (module === "people" || module === "activity") &&
    isEventFactQuestion(content.text) &&
    (!assistant || assistant.tools.includes("match.event_info"));
  const agentId = await agentOf(module, eventQuestion, assistant);
  if ((await redis.get(turnLock(id))) !== runId) throw new Error("本轮已过期");
  const turn = await store.begin({
    userId: request.userId,
    conversationId: id,
    runId,
    messageId: randomUUID(),
    model: agentId,
    content: content.text,
  });
  progress.seq = turn.seq;
  await announce(redis, request);
  await grantTools(redis, request, turn.seq);
  return { agentId, messages: messagesFor(eventQuestion, turn.context, content, module) };
}

async function emitDelta(
  redis: Redis,
  { id, messageId, runId }: Turn,
  progress: Progress,
  visible: string,
) {
  if (!visible) return;
  progress.answer += visible;
  await appendEvent(
    redis,
    id,
    {
      type: "message.delta",
      data: { message_id: messageId, delta: visible },
    },
    runId,
  );
}

async function answerTurn(runtime: TurnRuntime, request: Turn, progress: Progress) {
  const { redis, callAgent } = runtime;
  const { runId, module } = request;
  const { agentId, messages } = await startTurn(runtime, request, progress);
  // 同步助手配置可能要等一段时间。把旧消息交给模型之前再验一次权限。
  if (request.recheck) await request.recheck();
  const output = new AssistantOutputFilter();
  for await (const delta of callAgent(
    agentId,
    runId,
    messages,
    AbortSignal.timeout(TURN_TIMEOUT_MS),
  )) {
    if (delta.text) await emitDelta(redis, request, progress, output.push(delta.text));
    if (delta.finish) progress.finish = delta.finish;
  }
  const tail = output.flush();
  if (tail) await emitDelta(redis, request, progress, tail);
  if (!progress.answer.trim() && module === "profile" && progress.finish !== "error") {
    progress.answer = "";
    await emitDelta(redis, request, progress, "我们继续聊刚才的话题。你可以直接告诉我你的想法。");
  }
}

function retryMessage(module: Turn["module"]) {
  return module === "profile"
    ? "本轮对话未完成，请重试，也可以先手动填写画像。"
    : "本轮对话未完成，请重试";
}

async function completeEvents(
  redis: Redis,
  { id, runId, messageId, module }: Turn,
  finish: Progress["finish"],
) {
  try {
    if (finish === "error") {
      await appendEvent(
        redis,
        id,
        {
          type: "run.error",
          data: { code: "upstream_failed", message: retryMessage(module), retryable: true },
        },
        runId,
      );
    }
    await appendEvent(
      redis,
      id,
      {
        type: "message.done",
        data: { message_id: messageId, finish_reason: finish },
      },
      runId,
    );
  } finally {
    await releaseTurn(redis, id, runId);
  }
}

async function finishTurn(
  { redis, store }: TurnRuntime,
  turn: Turn,
  { seq, answer, finish }: Progress,
) {
  const { id, runId, messageId } = turn;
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
  await completeEvents(redis, turn, finish);
}

export async function runTurn(runtime: TurnRuntime, request: Turn) {
  const progress: Progress = { answer: "", finish: "stop" };
  try {
    await answerTurn(runtime, request, progress);
  } catch (error) {
    if (request.module === "profile") console.warn("画像访谈本轮执行失败");
    else console.warn("Agent 本轮执行失败", error instanceof Error ? error.message : "未知错误");
    progress.finish = "error";
  } finally {
    await finishTurn(runtime, request, progress);
  }
}
