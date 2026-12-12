/**
 * event.* 工具的占位定义。参数只是草案，由任务 30 细化（11 第 3 节）；细化时把 status 改为 stable，并记 CHANGELOG。
 * match.* 已由任务 41 细化，见 match.ts。
 *
 * 注意：发布、发放邀请码、修改成员、交换联系方式没有 AI 工具，只能由人在界面上操作。
 */
import { z } from "zod";
import { EventKind } from "../common";
import { defineTool } from "./define";

const Placeholder = z.record(z.string(), z.unknown());

export const EVENT_TOOLS = [
  defineTool({
    name: "event.get_draft",
    namespace: "event",
    status: "placeholder",
    sideEffect: "none",
    description: "（占位）读取策划案与活动档案草稿。",
    input: z.object({}),
    output: Placeholder,
  }),
  defineTool({
    name: "event.propose",
    namespace: "event",
    status: "placeholder",
    sideEffect: "draft",
    description: "（占位）修改策划案与活动档案，经 schema 校验。",
    input: z.object({ ops: z.array(Placeholder).min(1).max(30) }),
    output: Placeholder,
  }),
  defineTool({
    name: "event.apply_template",
    namespace: "event",
    status: "placeholder",
    sideEffect: "draft",
    description: "（占位）套用内置活动模板作为起点。",
    input: z.object({ kind: EventKind }),
    output: Placeholder,
  }),
  defineTool({
    name: "event.generate_cover",
    namespace: "event",
    status: "placeholder",
    sideEffect: "draft",
    description: "（占位）生成主视觉，结果进入画布等待确认。",
    input: z.object({ prompt: z.string().max(500), style: z.string().max(40).optional() }),
    output: Placeholder,
  }),
  defineTool({
    name: "event.propose_page",
    namespace: "event",
    status: "placeholder",
    sideEffect: "draft",
    description: "（占位）修改活动主页的积木。",
    input: z.object({ ops: z.array(Placeholder).min(1).max(30) }),
    output: Placeholder,
  }),
] as const;
