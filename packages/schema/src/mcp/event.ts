/**
 * event.* 工具：在 AI 对话里一边聊一边起草活动（11 第 6 节，决定 D31）。
 *
 * 核心规则：**事实只能来自主办方**。时间、地点、名额、费用、亮点、安排、须知这类内容，
 * 写入时必须带上主办方的原话（quote），服务端会拿它去对照对话记录；对不上就拒绝。
 * 名称、简介这类文案可以由 AI 起草，主办方在预览里看过、点发布才算数。
 * 发布、发放邀请码、修改成员没有 AI 工具。
 */
import { z } from "zod";
import { EventKind, Uuid } from "../common";
import { EventInfo, EventStatus, JoinPolicy, joinOptions } from "../event";
import { defineTool } from "./define";
import { EVENT_PLACEHOLDER_TOOLS } from "./placeholders";

/** AI 可以起草的文案 */
export const EVENT_COPY_FIELDS = [
  "title",
  "subtitle",
  "keywords",
  "description",
  "kind",
  "audience",
] as const;

/** 只能照主办方说的写，写入时要带原话 */
export const EVENT_FACT_FIELDS = [
  "starts_at",
  "ends_at",
  "location",
  "organizer_name",
  "capacity",
  "fee",
  "highlights",
  "agenda",
  "notes",
  "join_policy",
] as const;

export const EVENT_DRAFT_FIELDS = [...EVENT_COPY_FIELDS, ...EVENT_FACT_FIELDS] as const;
export const EventDraftField = z.enum(EVENT_DRAFT_FIELDS);
export type EventDraftField = z.infer<typeof EventDraftField>;

export function isEventFactField(field: EventDraftField) {
  return (EVENT_FACT_FIELDS as readonly string[]).includes(field);
}

/** said：主办方说过；ai：AI 起草的文案 */
export const EventOrigin = z.enum(["said", "ai"]);
export type EventOrigin = z.infer<typeof EventOrigin>;

export const EventDraftOp = z.object({
  field: EventDraftField,
  value: z
    .any()
    .describe(
      "字段的新值。title/subtitle/description/audience/location/organizer_name/fee 是字符串；" +
        "keywords 是最多 4 个字符串的数组；kind 使用活动起始配置中登记的类型代号；" +
        "starts_at/ends_at 是带时区的 ISO 时间，例如 2027-03-20T09:30:00+08:00；capacity 是整数；" +
        `join_policy 表示“谁能来”，可选 open（${joinOptions.open.label}）、approval（${joinOptions.approval.label}）或 roster（${joinOptions.roster.label}，需先设置可用核验方式才能发布）。` +
        "highlights 是最多 4 项 {title, text}；agenda 是最多 12 项 {time, title}；notes 是最多 8 条字符串。" +
        "传 null（或数组传空数组、字符串传空串）表示清空。",
    ),
  origin: EventOrigin.describe(
    "said：这个内容是主办方在对话里说的。ai：你根据他的想法起草的文案，只能用于名称、副标题、关键词、简介、面向人群、类型。",
  ),
  quote: z
    .string()
    .trim()
    .max(200)
    .optional()
    .describe(
      "主办方的原话，逐字摘自他的消息。写入时间、地点、名额、费用、亮点、安排、须知或“谁能来”时必填，服务端会核对。",
    ),
});
export type EventDraftOp = z.infer<typeof EventDraftOp>;

/** 模型看到的草稿 */
export const EventDraftView = z.object({
  event_id: Uuid,
  status: EventStatus,
  pending_changes: z.boolean().optional(),
  has_poster_background: z.boolean().optional(),
  kind: EventKind,
  /** 面向人群：不在页面上展示 */
  audience: z.string(),
  join_policy: JoinPolicy,
  info: EventInfo,
  /** 发布前还缺的必填项，全部填好时为空 */
  missing: z.array(z.string()),
  /** 今天的日期和星期（北京时间），换算“下周六”这类说法时用，例如 2026-12-11 周五 */
  today: z.string(),
});
export type EventDraftView = z.infer<typeof EventDraftView>;

export const eventGetDraft = defineTool({
  name: "event.get_draft",
  namespace: "event",
  status: "stable",
  sideEffect: "none",
  description:
    "读取本场活动及待确认的修改。published 表示已经发布，pending_changes 表示有待确认修改，has_poster_background 表示已上传海报背景。第一次调用时自动新建一份空草稿。每次开口前先读一遍。",
  input: z.object({}),
  output: EventDraftView,
});

export const eventPropose = defineTool({
  name: "event.propose",
  namespace: "event",
  status: "stable",
  sideEffect: "draft",
  description:
    "起草或修改活动，一次可提交多条。草稿里的普通字段会更新右侧预览，活动类型变更会先待主办方确认；已发布活动的修改都先待确认，主办方确认后生效。时间、地点、名额、费用、亮点、安排、须知和“谁能来”属于事实，" +
    "只能写主办方说过的，origin 填 said，并在 quote 里放他的原话；你不确定的先问他，不要猜。" +
    "名称、副标题、关键词、简介、面向人群、类型可以由你起草，origin 填 ai。" +
    "写入后右边的预览会马上更新，不用在聊天里把内容再念一遍。被拒绝的条目会说明原因，改好再写一次。",
  input: z.object({ ops: z.array(EventDraftOp).min(1).max(20) }),
  output: z.object({
    applied: z.array(EventDraftField),
    rejected: z.array(z.object({ field: z.string(), reason: z.string() })),
    draft: EventDraftView,
  }),
});

/** event.* 全部工具：两个已定，三个首版不做 */
export const EVENT_TOOLS = [eventGetDraft, eventPropose, ...EVENT_PLACEHOLDER_TOOLS] as const;
