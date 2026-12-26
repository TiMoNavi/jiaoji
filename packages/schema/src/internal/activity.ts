import { ReportSection, ReportTable } from "../report";
/** 活动板块（activity）的内部接口。改这里只影响它的提供方和调用方。 */
import { z } from "zod";
import { Uuid } from "../common";
import { query } from "./common";
import { NOTIFICATION_TARGET } from "./notify";

export const ACTIVITY_INTERNAL = {
  /** 核实日程变更、组队和板块举报处理结果是否仍可查看。 */
  notificationTarget: NOTIFICATION_TARGET,
  /** 主办方看的各板块总数和可导出的表；user_id 不是主办方时拒绝 */
  report: query(
    z.object({ event_id: Uuid, user_id: Uuid }),
    z.object({ sections: z.array(ReportSection), tables: z.array(ReportTable) }),
    15_000,
  ),
  /** 找人时限定范围：已签到的人、还没有队伍的人。活动没开对应的板块时 ids 为 null */
  pool: query(
    z.object({ event_id: Uuid, scope: z.enum(["checked_in", "no_team"]) }),
    z.object({ ids: z.array(Uuid).nullable() }),
  ),
  /** 本场项目看板上的项目，推荐时当作依据 */
  projects: query(
    z.object({ event_id: Uuid }),
    z.object({
      items: z.array(
        z.object({
          id: Uuid,
          title: z.string(),
          summary: z.string(),
          team_name: z.string().nullable(),
          members: z.array(Uuid),
        }),
      ),
    }),
  ),
};
