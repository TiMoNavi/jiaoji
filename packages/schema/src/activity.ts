/**
 * 活动里的功能模块（日程、签到……）的数据结构。见 docs/design/16-activity-plan.md 第 8 节。
 * 每个模块独立使用；模块之间只通过声明“提供什么、需要什么”连接。
 */
import { z } from "zod";
import { Uuid } from "./common";
import { activityIds } from "./generated/extensions/catalog";

export const ACTIVITY_KINDS = activityIds;
export const ActivityKind = z.enum(ACTIVITY_KINDS);
export type ActivityKind = z.infer<typeof ActivityKind>;

/** 模块之间能传递的几样东西；加模块时按需增加 */
export const ACTIVITY_RESOURCES = [
  "sessions",
  "attendees",
  "teams",
  "entries",
  "results",
  "completions",
] as const;
export type ActivityResource = (typeof ACTIVITY_RESOURCES)[number];

export const ACTIVITY_LIMIT = 20;
import type { RecordView, AutomationView } from "./records";
import type { NativeView } from "./generated/extensions/forms";
export * from "./generated/extensions/forms";

export interface Person {
  user_id: string;
  display_name: string;
}

/** 仅限本次入场同意在该海报署名的成员，缺少公开头像时用默认图。 */
export interface PosterPerson extends Person {
  avatar_url?: string | null;
}

/** 现场人员补签或确认任务时可选的本次入场者，不包含报名资料。 */
export interface OnsitePeople {
  /** 签到可选成员附本次入场的核对号，仅用来区分同名者。 */
  items: (Person & { checkin_ref?: string })[];
  self_id?: string;
}

const title = z.string().trim().min(1).max(30);
const links = z.record(z.string().max(20), Uuid);

export const CreateActivity = z.object({
  kind: ActivityKind,
  title: title.optional(),
  config: z.unknown().optional(),
  links: links.optional(),
  /** 主办方后台添加时显式关闭，旧调用者保留已有开关。 */
  open: z.boolean().optional(),
});
export type CreateActivity = z.infer<typeof CreateActivity>;

export const UpdateActivity = z.object({
  /** 改之前读到的版本号；别人先改过就拒绝 */
  version: z.int().nonnegative(),
  title: title.optional(),
  config: z.unknown().optional(),
  links: links.optional(),
  open: z.boolean().optional(),
});
export type UpdateActivity = z.infer<typeof UpdateActivity>;

export const ActivityAction = z.object({
  action: z.string().min(1).max(30),
  input: z.unknown().optional(),
  /** 客户端生成；同一个请求重发不会执行两次 */
  request_id: Uuid,
});
export type ActivityAction = z.infer<typeof ActivityAction>;

interface ActivityBase {
  id: string;
  title: string;
  open: boolean;
  version: number;
  links: Record<string, string>;
}

export type ActivityView = ActivityBase & (NativeView | RecordView | AutomationView);
export interface ActivityList {
  role: "organizer" | "member";
  /** 作为成员参加（管理员同时也参加） */
  participant: boolean;
  /** 能做现场补签和任务确认 */
  onsite: boolean;
  items: ActivityView[];
}
