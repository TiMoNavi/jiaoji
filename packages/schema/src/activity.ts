/**
 * 活动里的功能模块（日程、签到……）的数据结构。见 docs/design/16-activity-plan.md 第 8 节。
 * 每个模块独立使用；模块之间只通过声明“提供什么、需要什么”连接。
 */
import { z } from "zod";
import { IsoDateTime, Uuid } from "./common";

export const ACTIVITY_KINDS = ["schedule", "checkin"] as const;
export const ActivityKind = z.enum(ACTIVITY_KINDS);
export type ActivityKind = z.infer<typeof ActivityKind>;

/** 模块之间能传递的几样东西；加模块时按需增加 */
export const ACTIVITY_RESOURCES = ["sessions", "attendees"] as const;
export type ActivityResource = (typeof ACTIVITY_RESOURCES)[number];

export const ACTIVITY_LIMIT = 20;
export const SCHEDULE_ITEM_LIMIT = 100;

export const ScheduleItem = z
  .object({
    id: Uuid,
    title: z.string().trim().min(1).max(60),
    starts_at: IsoDateTime,
    ends_at: IsoDateTime.nullable(),
    /** 会场；多会场并行时用它分开 */
    track: z.string().trim().max(30),
    location: z.string().trim().max(60),
    speaker: z.string().trim().max(60),
    description: z.string().trim().max(200),
  })
  .refine((item) => !item.ends_at || Date.parse(item.ends_at) > Date.parse(item.starts_at), {
    message: "结束时间要晚于开始时间",
    path: ["ends_at"],
  });
export type ScheduleItem = z.infer<typeof ScheduleItem>;

export const ScheduleConfig = z.object({
  items: z.array(ScheduleItem).max(SCHEDULE_ITEM_LIMIT),
});
export type ScheduleConfig = z.infer<typeof ScheduleConfig>;

export const CheckinConfig = z.object({
  /** 分场签到时指向接入的日程里的一个环节 */
  item_id: Uuid.nullable(),
});
export type CheckinConfig = z.infer<typeof CheckinConfig>;

const title = z.string().trim().min(1).max(30);
const links = z.record(z.string().max(20), Uuid);

export const CreateActivity = z.object({
  kind: ActivityKind,
  title: title.optional(),
  config: z.unknown().optional(),
  links: links.optional(),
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

export interface ScheduleData {
  /** 本人收藏的环节 */
  favorites: string[];
}

export interface CheckinData {
  /** 本人签到时间 */
  checked_in_at: string | null;
  /** 只有主办方能看到：已签到的成员和应到人数 */
  present?: { user_id: string; at: string; by: "scan" | "organizer" }[];
  expected?: number;
}

export interface CheckinCode {
  token: string;
  /** 多少秒后换一个新的 */
  refresh_in: number;
}

interface ActivityBase {
  id: string;
  title: string;
  open: boolean;
  version: number;
  links: Record<string, string>;
}

export type ActivityView = ActivityBase &
  (
    | { kind: "schedule"; config: ScheduleConfig; data: ScheduleData }
    | { kind: "checkin"; config: CheckinConfig; data: CheckinData }
  );

export interface ActivityList {
  role: "organizer" | "member";
  items: ActivityView[];
}
