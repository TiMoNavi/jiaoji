import { z } from "zod";
import { Uuid, IsoDateTime } from "../../common";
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

/** 主办方确认已获讲者授权。附件位置由服务产生，客户端只选环节和开关。 */
export const ScheduleHandouts = z.strictObject({ item_id: Uuid, on: z.boolean() });
export type ScheduleHandouts = z.infer<typeof ScheduleHandouts>;

export interface ScheduleData {
  /** 本人收藏的环节 */
  favorites: string[];
  /** 与本人其他收藏时间重叠的环节编号，不阻止收藏 */
  conflicts?: string[];
  /** 环节编号 → 本次授权的附件 entry_id。未开通的环节不返回位置。 */
  handouts?: Record<string, string>;
}
