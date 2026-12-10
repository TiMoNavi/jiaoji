/**
 * 画像引导流程的状态（02 第 2 节）。状态保存在服务端（builder_sessions，任务 21），
 * 每轮注入模型上下文，同时经 SSE `checklist` 事件推给前端顶栏。
 */
import { z } from "zod";

export const BUILDER_PHASES = [
  "P0_prepare",
  "P1_opening",
  "P2_review",
  "P3_interview",
  "P4_seeking",
  "P5_optional",
  "P6_confirm",
  "P7_publish",
  "done",
] as const;
export const BuilderPhase = z.enum(BUILDER_PHASES).meta({
  id: "BuilderPhase",
  description:
    "P0 准备 · P1 开场收材料 · P2 核对材料 · P3 补缺访谈 · P4 本场想找 · P5 选填 · P6 生成与确认 · P7 隐私与发布",
});
export type BuilderPhase = z.infer<typeof BuilderPhase>;

export const ChecklistEntry = z
  .object({
    /** 清单项原文，例如 "projects>=1" */
    item: z.string(),
    key: z.string(),
    label: z.string().max(40),
    min: z.int().nonnegative(),
    count: z.int().nonnegative(),
    done: z.boolean(),
    required: z.boolean(),
  })
  .meta({ id: "ChecklistEntry" });
export type ChecklistEntry = z.infer<typeof ChecklistEntry>;

export const ChecklistState = z
  .object({
    phase: BuilderPhase,
    entries: z.array(ChecklistEntry),
    done: z.int().nonnegative(),
    total: z.int().nonnegative(),
    /** 待用户确认的条目数（P2 核对中） */
    pending: z.int().nonnegative().default(0),
  })
  .meta({ id: "ChecklistState" });
export type ChecklistState = z.infer<typeof ChecklistState>;
