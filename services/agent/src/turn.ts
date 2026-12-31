import { randomUUID } from "node:crypto";
import type { ResolvedAssistant, SseEvent, UiShowSkillsArgs } from "@jiaoji/schema";
import type { AgentMessage, createLibreChat } from "./librechat";
import { failureSummary } from "./librechat-failure";
import type { createAgentStore } from "./store";
import { delegateCurrentTurn, revoke } from "./gateway";
import { appendEvent, releaseTurn, turnLock, type Redis } from "./replay";
import { isEventFactQuestion } from "./event-question";
import { recentTargets } from "./skill-charts";
import { chartAnswer, chartPlan } from "./chart-turn";
import { answerInstructions } from "./answers";
import type { SavedChart } from "./answers/chart-review";
import type { MatchReview } from "./people-check";
import {
  AssistantOutputFilter,
  conciseAnswer,
  conciseTurn,
  sanitizeAssistantOutput,
} from "./output";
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

export interface Turn {
  id: string;
  userId: string;
  runId: string;
  messageId: string;
  content: ReturnType<typeof redactContacts>;
  module?: string;
  assistant?: ResolvedAssistant;
  matches?: MatchReview;
  interviewAdmission?: string;
  recheck?: (events?: SseEvent[]) => Promise<ResolvedAssistant | void>;
}

interface Progress {
  seq?: number;
  answer: string;
  chartReply?: SavedChart;
  failure?: unknown;
  finish: Extract<SseEvent, { type: "message.done" }>["data"]["finish_reason"];
}

function messagesFor(
  eventQuestion: boolean,
  context: AgentMessage[],
  content: Turn["content"],
  module?: string,
): AgentMessage[] {
  return [
    ...(module === "activity" || module === "people"
      ? [
          {
            role: "system" as const,
            content: assistantInstructions(module, content.text),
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

function assistantInstructions(module: string, question: string) {
  const scope =
    module === "activity"
      ? "只回答本场开放的活动问题，不能找人、看人或展示人物图表。要找人需先发布画像且本场已开启。"
      : "可以在这段对话里接着找人。每次请求能力分析、与我对照、全场分布，都必须在当前轮重新调用 ui_show_skills_mcp_jiaoji-ui 的 person、pair、event。只传类型和已展示的目标，按最近一批简卡从 1 起的 position 选人。不能用之前的出图回复代替本轮调用。不猜数字，不打分。想认识时只用 match.introduce 打开申请窗，不能写申请理由。";
  const length = conciseTurn(module, question)
    ? "回复限 80 字内，先说答案。"
    : "用户要求细说，可适当展开。";
  return (
    "你是活动助手。问日程先查 activity.schedule，按工具实际返回回答。" +
    scope +
    length +
    (module === "people" ? answerInstructions : "") +
    "不能代发、确认或承诺已完成操作。"
  );
}

async function announce(redis: Redis, { id, messageId, runId, content }: Turn) {
  const after = await appendEvent(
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
  return after;
}

function grantTools(
  redis: Redis,
  { id, userId, runId, assistant, interviewAdmission }: Turn,
  seq: number,
  expectedChart?: UiShowSkillsArgs,
) {
  return delegateCurrentTurn(redis, runId, {
    userId,
    conversationId: id,
    turn: seq,
    ...(expectedChart ? { expectedChart } : {}),
    ...(interviewAdmission ? { interviewAdmission } : {}),
    ...(assistant
      ? {
          assistant: {
            ref: assistant.ref,
            event_id: assistant.event_id,
            purpose: assistant.purpose,
            revision: assistant.revision,
            ...(assistant.selected_event ? { selected_event: true } : {}),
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
  const after = await announce(redis, request);
  return {
    agentId,
    after,
    seq: turn.seq,
    messages: messagesFor(eventQuestion, turn.context, content, module),
  };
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
      data: { message_id: messageId, delta: progress.chartReply ? "" : visible },
      ...(progress.chartReply ? { chartReply: progress.chartReply } : {}),
    },
    runId,
  );
}

async function prepareMessages(runtime: TurnRuntime, request: Turn, progress: Progress) {
  const { redis } = runtime;
  const { module } = request;
  const { agentId, messages, after, seq } = await startTurn(runtime, request, progress);
  // 同步助手配置可能要等一段时间。把旧消息交给模型之前再验一次权限。
  const people = module === "people" && request.assistant?.tools.includes("match.find");
  const latest =
    people && request.recheck && (progress.seq ?? 0) > 1
      ? await recentTargets(redis, request.id, request.content.text)
      : undefined;
  if (request.recheck) await request.recheck(latest ? [latest.event] : undefined);
  if (latest) messages.unshift({ role: "system", content: latest.content });
  const plan = chartPlan(request, latest);
  if (plan?.hint) messages.splice(-1, 0, { role: "system", content: plan.hint });
  if (!plan?.clarification) await grantTools(redis, request, seq, plan?.expectedChart);
  return { agentId, messages, after, plan };
}

async function answerTurn(runtime: TurnRuntime, request: Turn, progress: Progress) {
  const { redis, callAgent } = runtime;
  const { runId, module } = request;
  const { agentId, messages, after, plan } = await prepareMessages(runtime, request, progress);
  if (plan?.clarification) return emitDelta(redis, request, progress, plan.clarification);
  const output = new AssistantOutputFilter();
  // 活动助手即使细说也要先核对本轮是否真的发了所说的图，不能先把错误的确认送到页面。
  const verify = module === "people" || module === "activity";
  for await (const delta of callAgent(
    agentId,
    runId,
    messages,
    AbortSignal.timeout(TURN_TIMEOUT_MS),
  )) {
    if (delta.text) {
      const visible = output.push(delta.text);
      if (!verify) await emitDelta(redis, request, progress, visible);
    }
    if (delta.finish) progress.finish = delta.finish;
  }
  let answer = output.flush();
  if (verify) {
    const reply = await chartAnswer(redis, request, after, plan, output.result());
    progress.chartReply = reply.review;
    answer = reply.text;
    if (conciseTurn(module, request.content.text)) answer = conciseAnswer(answer);
  }
  await emitDelta(redis, request, progress, answer);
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
  { seq, answer, finish, chartReply, failure }: Progress,
) {
  const { id, runId, messageId } = turn;
  if (finish === "error") {
    const label = turn.module === "profile" ? "画像访谈" : "Agent ";
    console.warn(label + "本轮执行失败（" + failureSummary(failure) + "）");
  }
  await revoke(redis, runId).catch(() => undefined);
  try {
    if (seq !== undefined) {
      await store.finish({
        conversationId: id,
        runId,
        messageId,
        seq: seq + 1,
        content: chartReply ? "" : redactContacts(sanitizeAssistantOutput(answer)).text,
        status: finish === "error" ? "failed" : "completed",
      });
    }
  } catch (error) {
    console.warn("Agent 回复写入失败（" + failureSummary(error) + "）");
    finish = "error";
  }
  await completeEvents(redis, turn, finish);
}

export async function runTurn(runtime: TurnRuntime, request: Turn) {
  const progress: Progress = { answer: "", finish: "stop" };
  try {
    await answerTurn(runtime, request, progress);
  } catch (error) {
    progress.failure = error;
    progress.finish = "error";
  } finally {
    await finishTurn(runtime, request, progress);
  }
}
