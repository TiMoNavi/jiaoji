/**
 * event.* 与 match.* 工具的占位定义。参数只是草案：
 * - event.* 由任务 30 细化（11 第 3 节）；
 * - match.* 由任务 41 按 40 的选型结论细化（09 第 3 节）。
 * 细化时把 status 改为 stable，并记 CHANGELOG。
 *
 * 注意：发布、发放邀请码、修改成员、交换联系方式没有 AI 工具，只能由人在界面上操作。
 */
import { z } from "zod";
import { EventKind, Uuid } from "../common";
import { FactRole } from "../fact";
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

const PersonId = Uuid;

export const MATCH_TOOLS = [
  defineTool({
    name: "match.my_edges",
    namespace: "match",
    status: "placeholder",
    sideEffect: "none",
    description: "（占位）我已预计算好的关系边，可按时段、类型、是否见过筛选。",
    input: z.object({
      filter: z
        .object({
          phase: z.string().optional(),
          kind: z.string().optional(),
          met: z.boolean().optional(),
        })
        .optional(),
    }),
    output: Placeholder,
  }),
  defineTool({
    name: "match.search",
    namespace: "match",
    status: "placeholder",
    sideEffect: "none",
    description: "（占位）混合检索：全文 + 向量，可以按角色过滤。",
    input: z.object({ query: z.string().max(200), role: FactRole.optional() }),
    output: Placeholder,
  }),
  defineTool({
    name: "match.who_offers",
    namespace: "match",
    status: "placeholder",
    sideEffect: "none",
    description: "（占位）谁能提供 x。",
    input: z.object({ x: z.string().max(200) }),
    output: Placeholder,
  }),
  defineTool({
    name: "match.who_seeks",
    namespace: "match",
    status: "placeholder",
    sideEffect: "none",
    description: "（占位）谁在找 x。",
    input: z.object({ x: z.string().max(200) }),
    output: Placeholder,
  }),
  defineTool({
    name: "match.get_person",
    namespace: "match",
    status: "placeholder",
    sideEffect: "none",
    description: "（占位）放大：此人对我可见、并且可以被引用的全部事实。",
    input: z.object({ id: PersonId }),
    output: Placeholder,
  }),
  defineTool({
    name: "match.compare",
    namespace: "match",
    status: "placeholder",
    sideEffect: "none",
    description: "（占位）把几个人并排比较。",
    input: z.object({ ids: z.array(PersonId).min(2).max(6) }),
    output: Placeholder,
  }),
  defineTool({
    name: "match.set_intent",
    namespace: "match",
    status: "placeholder",
    sideEffect: "draft",
    description: "（占位）记录“此刻想找”：长期 / 本场 / 此刻三层，各有有效期。",
    input: z.object({
      text: z.string().max(300),
      layer: z.enum(["long_term", "event", "now"]),
      ttl_minutes: z.int().positive().optional(),
    }),
    output: Placeholder,
  }),
  defineTool({
    name: "match.introduce",
    namespace: "match",
    status: "placeholder",
    sideEffect: "ui",
    description: "（占位）发起介绍草稿；真正发送需要用户在界面上确认。",
    input: z.object({ id: PersonId, note: z.string().max(300) }),
    output: Placeholder,
  }),
] as const;
