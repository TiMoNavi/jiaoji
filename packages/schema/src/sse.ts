/**
 * 对话 SSE 事件（05 第 3 节；10 实现，14 消费）。
 *
 * 线上格式：
 *   id: <seq>            每个会话内单调递增，用于 Last-Event-ID 断线续传
 *   event: <type>
 *   data: <JSON：SseEvent 去掉 id 和 type 之后的 data 字段>
 *
 * 工具事件只带简短摘要，不带原始数据；任何事件都不得包含联系方式原值。
 */
import { z } from "zod";
import { CanvasOp, ChangeSource } from "./canvas";
import { IsoDateTime, Uuid } from "./common";
import { ChecklistState } from "./flow";
import { MaterialSummary } from "./mcp/material";
import { UiDirective } from "./mcp/ui";

const envelope = <T extends string, D extends z.ZodType>(type: T, data: D) =>
  z.object({
    id: z.int().nonnegative(),
    type: z.literal(type),
    /** 服务端产生事件的时间；线上格式不传，客户端可用接收时间补上 */
    at: IsoDateTime.optional(),
    data,
  });

export const SseMessageStarted = envelope(
  "message.started",
  z.object({ message_id: Uuid, role: z.literal("assistant"), run_id: Uuid.optional() }),
);
export const SseMessageDelta = envelope(
  "message.delta",
  z.object({ message_id: Uuid, delta: z.string() }),
);
export const SseMessageDone = envelope(
  "message.done",
  z.object({
    message_id: Uuid,
    finish_reason: z.enum(["stop", "length", "error", "cancelled"]).default("stop"),
  }),
);
export const SseToolStarted = envelope(
  "tool.started",
  z.object({ call_id: z.string(), tool: z.string(), summary: z.string().max(120) }),
);
export const SseToolFinished = envelope(
  "tool.finished",
  z.object({
    call_id: z.string(),
    tool: z.string(),
    ok: z.boolean(),
    summary: z.string().max(120),
  }),
);

export const CanvasPatch = z
  .discriminatedUnion("module", [
    z.object({
      module: z.literal("profile"),
      draft_id: z.string(),
      draft_version: z.int().nonnegative(),
      ops: z.array(CanvasOp),
      src: ChangeSource,
      run_id: Uuid.optional(),
    }),
    z.object({
      module: z.enum(["event", "people"]),
      draft_id: z.string(),
      draft_version: z.int().nonnegative(),
      /** 由 30 / 43 定义各自的操作 */
      ops: z.array(z.record(z.string(), z.unknown())),
      src: ChangeSource,
      run_id: Uuid.optional(),
    }),
  ])
  .meta({ id: "CanvasPatch" });
export type CanvasPatch = z.infer<typeof CanvasPatch>;

export const SseCanvasPatch = envelope("canvas.patch", CanvasPatch);
export const SseUiDirective = envelope("ui.directive", UiDirective);
export const SseChecklist = envelope("checklist", ChecklistState);
export const SseMaterialUpdated = envelope(
  "material.updated",
  z.object({ material: MaterialSummary }),
);
export const SseRunError = envelope(
  "run.error",
  z.object({ code: z.string(), message: z.string(), retryable: z.boolean() }),
);

export const SseEvent = z
  .discriminatedUnion("type", [
    SseMessageStarted,
    SseMessageDelta,
    SseMessageDone,
    SseToolStarted,
    SseToolFinished,
    SseCanvasPatch,
    SseUiDirective,
    SseChecklist,
    SseMaterialUpdated,
    SseRunError,
  ])
  .meta({ id: "SseEvent" });
export type SseEvent = z.infer<typeof SseEvent>;
export type SseEventType = SseEvent["type"];
export type SseEventInput = z.input<typeof SseEvent>;

/** 序列化成 SSE 线上格式 */
export function encodeSse(event: SseEventInput): string {
  const lines = JSON.stringify(event.data)
    .split("\n")
    .map((l) => `data: ${l}`)
    .join("\n");
  return `id: ${event.id}\nevent: ${event.type}\n${lines}\n\n`;
}

/** 解析 SSE 文本流中的一个块（不含结尾空行）。用于测试和模拟回放 */
export function decodeSseBlock(block: string): { id: number; type: string; data: unknown } | null {
  let id: number | undefined;
  let type: string | undefined;
  const data: string[] = [];
  for (const line of block.split("\n")) {
    if (line.startsWith("id: ")) id = Number(line.slice(4));
    else if (line.startsWith("event: ")) type = line.slice(7);
    else if (line.startsWith("data: ")) data.push(line.slice(6));
  }
  if (id === undefined || type === undefined) return null;
  return { id, type, data: JSON.parse(data.join("\n")) };
}
