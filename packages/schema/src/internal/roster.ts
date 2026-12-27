/** 名单（roster）的内部接口。改这里只影响它的提供方和调用方。 */
import { z } from "zod";
import { IsoDateTime, Uuid } from "../common";
import { Done, method, query } from "./common";

const applicants = z.array(Uuid).max(5000);
export const ROSTER_INTERNAL = {
  /** 暂时保留当前题版，单人或批量都只返回本次提交的合格成员编号。 */
  beginRegistration: method(
    z.strictObject({
      event_id: Uuid,
      user_ids: applicants
        .min(1)
        .refine((ids) => new Set(ids.map((id) => id.toLowerCase())).size === ids.length),
    }),
    z.strictObject({ token: Uuid, eligible: applicants }),
    15_000,
  ),
  finishRegistration: method(z.strictObject({ token: Uuid }), Done),
  /** 活动服务发布和切换规则前只核对状态，不取名单内容。 */
  enrollment: query(
    z.object({ event_id: Uuid }),
    z.object({ configured: z.boolean(), admits: z.boolean(), ready: z.boolean() }),
  ),
  /** 入场前只返回本场本人的必答题是否已答完。 */
  registrationComplete: query(
    z.object({ event_id: Uuid, user_id: Uuid }),
    z.object({ complete: z.boolean() }),
  ),
  /** 两场的创建者复制报名题到新草稿，不带名单或答卷。 */
  copyRegistrationForm: method(
    z.object({ source_event_id: Uuid, event_id: Uuid, user_id: Uuid }),
    Done,
    15_000,
  ),
  /** 仅管理员导出时使用。本次入场标识只用于关联，不能写入导出的文件。 */
  reconciliation: method(
    z.strictObject({ event_id: Uuid, user_id: Uuid }),
    z.strictObject({
      classes: z.array(
        z.strictObject({ admission_id: Uuid, class_name: z.string().min(1).max(80) }),
      ),
      submitted: z.array(Uuid),
      /** 没有有效题时不把没提交显示为待办。旧服务未说明时也留空。 */
      form_enabled: z.boolean().optional(),
    }),
    15_000,
  ),
  /** 仅供持久化匿名汇总后的清理流程调用。名单服务另行复核本场结束时间。 */
  cleanup: method(
    z.strictObject({ event_id: Uuid, ends_at: IsoDateTime, summary_complete: z.literal(true) }),
    z.strictObject({ cleaned: z.literal(true) }),
    15_000,
  ),
  /** 名单认领情况，只有总数 */
  summary: query(
    z.object({ event_id: Uuid }),
    z.object({ total: z.number().int(), claimed: z.number().int() }),
  ),
};
