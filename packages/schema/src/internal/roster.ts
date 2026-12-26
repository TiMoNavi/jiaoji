/** 名单（roster）的内部接口。改这里只影响它的提供方和调用方。 */
import { z } from "zod";
import { Uuid } from "../common";
import { query } from "./common";

export const ROSTER_INTERNAL = {
  /** 活动服务发布和切换规则前只核对状态，不取名单内容。 */
  enrollment: query(
    z.object({ event_id: Uuid }),
    z.object({ configured: z.boolean(), admits: z.boolean(), ready: z.boolean() }),
  ),
  /** 名单认领情况，只有总数 */
  summary: query(
    z.object({ event_id: Uuid }),
    z.object({ total: z.number().int(), claimed: z.number().int() }),
  ),
};
