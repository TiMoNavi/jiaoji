/**
 * SSE 回放脚本：一轮模拟的画像访谈。步骤里的 propose 会真的写进 DraftStore，
 * 所以 canvas.patch 的版本号与 GET /api/drafts/{id} 一致。
 */
import type { ChecklistState, ProposeInput, SseEventInput, UiDirective } from "@jiaoji/schema";
import type { DraftStore } from "../mcp/draft-store";

export type ReplayStep =
  | { kind: "say"; text: string }
  | { kind: "tool"; tool: string; started: string; finished: string; ok?: boolean }
  | { kind: "propose"; input: ProposeInput; summary: string }
  | { kind: "directive"; directive: Omit<UiDirective, "directive_id"> }
  | { kind: "checklist"; state: ChecklistState };

export interface ReplayScript {
  name: string;
  draftId: string;
  eventId?: string;
  steps: ReplayStep[];
}

/** 按脚本生成事件（会修改 store），id 从 startId 开始递增 */
export function runReplay(
  script: ReplayScript,
  store: DraftStore,
  opts: { startId?: number; messageId?: string; runId?: string } = {},
): SseEventInput[] {
  let id = opts.startId ?? 1;
  const messageId = opts.messageId ?? crypto.randomUUID();
  const runId = opts.runId ?? crypto.randomUUID();
  const out: SseEventInput[] = [];
  const push = (e: Omit<SseEventInput, "id">) => out.push({ ...e, id: id++ } as SseEventInput);

  push({
    type: "message.started",
    data: { message_id: messageId, role: "assistant", run_id: runId },
  });
  let call = 0;
  for (const step of script.steps) {
    switch (step.kind) {
      case "say":
        // 按两三个字一段切开，模拟流式输出
        for (const chunk of step.text.match(/.{1,3}/gsu) ?? []) {
          push({ type: "message.delta", data: { message_id: messageId, delta: chunk } });
        }
        break;
      case "tool": {
        const callId = `call_${++call}`;
        push({
          type: "tool.started",
          data: { call_id: callId, tool: step.tool, summary: step.started },
        });
        push({
          type: "tool.finished",
          data: { call_id: callId, tool: step.tool, ok: step.ok ?? true, summary: step.finished },
        });
        break;
      }
      case "propose": {
        const callId = `call_${++call}`;
        push({
          type: "tool.started",
          data: { call_id: callId, tool: "profile.propose", summary: "正在写入草稿……" },
        });
        const { result, ops } = store.propose(script.draftId, step.input, {
          eventId: script.eventId ?? null,
        });
        if (ops.length) {
          push({
            type: "canvas.patch",
            data: {
              module: "profile",
              draft_id: script.draftId,
              draft_version: result.draft_version,
              ops,
              src: "ai",
              run_id: runId,
            },
          });
        }
        push({
          type: "tool.finished",
          data: {
            call_id: callId,
            tool: "profile.propose",
            ok: result.rejected.length === 0,
            summary: step.summary,
          },
        });
        break;
      }
      case "directive":
        push({
          type: "ui.directive",
          data: { ...step.directive, directive_id: `dir_${id}` } as UiDirective,
        });
        break;
      case "checklist":
        push({ type: "checklist", data: step.state });
        break;
    }
  }
  push({ type: "message.done", data: { message_id: messageId, finish_reason: "stop" } });
  return out;
}

/** 示例：黑客松新用户的第一轮——读材料、写入一条“能给”、问组队状态 */
export function hackathonOpeningScript(draftId: string, eventId: string): ReplayScript {
  return {
    name: "hackathon-opening",
    draftId,
    eventId,
    steps: [
      { kind: "say", text: "你好！我先看看你给的代码主页，再帮你把名片补完整。" },
      {
        kind: "tool",
        tool: "material.fetch_link",
        started: "正在读取链接……",
        finished: "读取完成",
      },
      {
        kind: "propose",
        summary: "写入了 1 处",
        input: {
          ops: [
            {
              op: "add",
              block: "offers",
              text: "能做跨平台桌面应用（Rust + Tauri）",
              value: { title: "能做跨平台桌面应用", description: "Rust + Tauri" },
              origin: "material" as const,
              quote: "Rust + Tauri",
              src: { kind: "link", url: "https://example.com/clipboard-tool" },
            },
          ],
        },
      },
      { kind: "say", text: "看到你做过剪贴板工具。这次你现在的组队状态是？" },
      {
        kind: "directive",
        directive: {
          tool: "ui.ask_choice",
          args: {
            question: "现在的组队状态",
            options: [
              { id: "solo", label: "还没队伍" },
              { id: "partial", label: "有队伍，还缺人" },
              { id: "full", label: "已经组满" },
            ],
            multi: false,
            allow_other: true,
          },
        },
      },
      {
        kind: "checklist",
        state: {
          phase: "P3_interview",
          entries: [
            {
              item: "headline",
              key: "headline",
              label: "一句话定位",
              min: 1,
              count: 1,
              done: true,
              required: true,
            },
            {
              item: "projects>=1",
              key: "projects",
              label: "作品",
              min: 1,
              count: 2,
              done: true,
              required: true,
            },
            {
              item: "team",
              key: "team",
              label: "组队状态",
              min: 1,
              count: 0,
              done: false,
              required: true,
            },
          ],
          done: 2,
          total: 3,
          pending: 0,
        },
      },
    ],
  };
}
