/** 名单（roster）的内部接口。改这里只影响它的提供方和调用方。 */
import { z } from "zod";
import { Uuid } from "../common";
import { Done, method, query } from "./common";

export const ROSTER_INTERNAL = {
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
  /** 名单认领情况，只有总数 */
  summary: query(
    z.object({ event_id: Uuid }),
    z.object({ total: z.number().int(), claimed: z.number().int() }),
  ),
};
