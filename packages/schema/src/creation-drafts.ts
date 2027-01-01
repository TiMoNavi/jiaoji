import { z } from "zod";
import { Uuid } from "./common";
import type { EventTemplateId } from "./phase-guide";
import { draftData } from "./generated/extensions/catalog";

/** 一次填表只生成一份候选，不能传对话、工具、成员名单或外部给出的画像。 */
export const creationDraftPath = "/conversations/drafts/compose";
export const CreationHost = z.enum(["event", "team", "project", "automation", "recap"]);
export type CreationHost = z.infer<typeof CreationHost>;
const key = z.string().regex(/^[a-z][a-z0-9_]{0,31}$/);
export const CreationDraftInput = z
  .strictObject({
    id: key,
    idea: z.string().trim().min(2).max(500),
    event_id: Uuid.optional(),
    activity_id: Uuid.optional(),
    activity_version: z.int().nonnegative().optional(),
    /** 从已登录表单带回，不代替服务端会话鉴权。 */
    expected_user_id: Uuid.optional(),
    use_own_profile: z.boolean().optional(),
    choices: z
      .array(z.strictObject({ key, value: z.string().trim().min(1).max(60) }))
      .max(2)
      .optional(),
  })
  .refine((i) => Boolean(i.event_id) === Boolean(i.activity_id), "请从当前活动重新打开起草");
export type CreationDraftInput = z.infer<typeof CreationDraftInput>;

export const CreationDraftField = z
  .strictObject({
    key,
    value: z.string().trim().min(1).max(2000),
    origin: z.enum(["ai", "said", "selected"]),
    quote: z.string().trim().min(1).max(500).optional(),
  })
  .refine((f) => f.origin !== "said" || f.quote === f.value, "本人说的内容必须保留原话");
export type CreationDraftField = z.infer<typeof CreationDraftField>;
export const CreationDraft = z
  .strictObject({
    id: key,
    fields: z.array(CreationDraftField).max(16),
  })
  .refine(
    (d) => new Set(d.fields.map((f) => f.key)).size === d.fields.length,
    "起草结果有重复字段",
  );
export type CreationDraft = z.infer<typeof CreationDraft>;

/** 空值表示没有签到依据。只有活动模块持有这份统计，浏览器不能提交。 */
export const RecapFacts = z.strictObject({
  sessions: z.int().nonnegative(),
  attendees: z.int().nonnegative().nullable(),
  projects: z.int().nonnegative(),
  /** 已经办完的环节名称，只给主办方写回顾用 */
  session_titles: z.array(z.string().trim().min(1).max(80)).max(8).optional(),
});
export type RecapFacts = z.infer<typeof RecapFacts>;
export interface RecapWindow {
  id: string;
  starts_at: string | null;
  ends_at: string;
  template_id: EventTemplateId | null;
}
export type DraftSource =
  "idea" | "own_publication" | "event_brief" | "linked_team" | "verified_facts";
export interface DraftFieldSpec {
  key: string;
  label: string;
  control: "line" | "text" | "tags" | "choice";
  length: number;
  required?: boolean;
  policy: "suggest" | "verbatim" | "manual" | "select";
  hint?: string;
}
export interface DraftDescription {
  id: string;
  host: CreationHost;
  title: string;
  /** 宿主绑定的原有操作。只准修改待确认的本地表单。 */
  target: "prepare_event" | "create_team" | "submit_project" | "prepare_summary" | "prepare_recap";
  sources: readonly DraftSource[];
  fields: readonly DraftFieldSpec[];
  questions: readonly { key: string; label: string; options: readonly string[] }[];
  next: string;
}
export const DRAFTS: readonly DraftDescription[] = Object.values(draftData);
export function findDraft(id: string) {
  return DRAFTS.find((d) => d.id === id);
}
export function draftsFor(host: CreationHost) {
  return DRAFTS.filter((d) => d.host === host);
}

/** 凭本次身份取材，版本号只作发送前后复验，不交给外部模型。 */
export const CreationSourceInput = z.strictObject({
  user_id: Uuid,
  event_id: Uuid,
  activity_id: Uuid,
  operation: z.enum(["create_team", "submit_project"]),
});
export type CreationSourceInput = z.infer<typeof CreationSourceInput>;
const revision = z.string().min(1).max(256);
const excerpt = z.string().trim().min(1).max(1000);
export const CreationSource = z
  .strictObject({
    revision,
    event_brief: excerpt.optional(),
    linked_team: excerpt.optional(),
  })
  .refine((s) => !(s.event_brief && s.linked_team), "不可混用两种资料");
export type CreationSource = z.infer<typeof CreationSource>;
export const OwnDraftExcerpt = z.strictObject({ revision, text: excerpt }).nullable();
export type OwnDraftExcerpt = z.infer<typeof OwnDraftExcerpt>;
