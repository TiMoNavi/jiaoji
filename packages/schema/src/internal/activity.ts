import { ReportSection, ReportTable } from "../report";
/** 活动板块（activity）的内部接口。改这里只影响它的提供方和调用方。 */
import { z } from "zod";
import { CompetitionEntry, EventAccessFlags } from "../extension-contracts";
import { Uuid } from "../common";
import { ACTIVITY_LIMIT, ActivityKind } from "../activity";
import { EventTemplateId } from "../phase-guide";
import { method, query } from "./common";
import { AutomationAccess, AutomationPermit } from "../isolation";
import { CreationSourceInput, CreationSource } from "../creation-drafts";
import { NOTIFICATION_TARGET } from "./notify";
import { ACTIVITY_CARD_QUERIES } from "./activity-cards";

export const ActivityPresetInput = z.object({
  event_id: Uuid,
  user_id: Uuid,
  template_id: EventTemplateId,
  competition_entry: CompetitionEntry.optional(),
});
export type ActivityPresetInput = z.infer<typeof ActivityPresetInput>;

export const ActivityCopyInput = ActivityPresetInput.extend({
  source_event_id: Uuid,
  template_id: EventTemplateId.optional(),
});
export type ActivityCopyInput = z.infer<typeof ActivityCopyInput>;

export const ActivityPresetIssue = z.object({
  activity_id: Uuid,
  kind: ActivityKind,
  field: z.enum(["items", "item_id", "judges", "tasks", "prizes", "min_tasks", "links", "config"]),
  message: z.string().min(1),
});
export type ActivityPresetIssue = z.infer<typeof ActivityPresetIssue>;

/** 给主办方检查草稿，只返回板块摘要，不带配置、参与者或现场数据。 */
export const ActivityPresetStatus = z.object({
  created: z.boolean(),
  activities: z
    .array(
      z.object({
        id: Uuid,
        kind: ActivityKind,
        title: z.string().min(1).max(30),
        open: z.boolean(),
        /** 与参加者读取共用的配置判断。开关和准备建议独立于此。 */
        configured: z.boolean().optional(),
        links: z.record(z.string().max(20), Uuid),
      }),
    )
    .max(ACTIVITY_LIMIT),
  issues: z.array(ActivityPresetIssue),
});
export type ActivityPresetStatus = z.infer<typeof ActivityPresetStatus>;

/** 仅在内部供导出时逐行匹配本次入场，编号不写入 CSV。无可靠轮次的旧签到不关联班级。 */
const internalTable = ReportTable.extend({
  admission_ids: z.array(Uuid.nullable()).optional(),
}).refine((table) => !table.admission_ids || table.admission_ids.length === table.rows.length);

const attendance = query(
  z.strictObject({ event_id: Uuid }),
  z.strictObject({ enabled: z.boolean(), user_ids: z.array(Uuid) }),
  15_000,
);

export const ACTIVITY_INTERNAL = {
  automationAccess: method(AutomationAccess, AutomationPermit),
  creationSource: query(CreationSourceInput, CreationSource),
  /** 仅供 match 核对复盘分母，历史签到包括关闭前的记录和管理者补录。 */
  attendance,
  ...ACTIVITY_CARD_QUERIES,
  /** 助手只看现有板块和明确关闭的入口，不读设置或参与资料。 */
  enabledKinds: query(
    z.object({ event_id: Uuid }),
    z.object({ kinds: z.array(ActivityKind), entrances: EventAccessFlags.optional() }),
  ),
  /** 新场第一次带出默认板块，已有内容时原样保留。 */
  applyPreset: method(ActivityPresetInput, ActivityPresetStatus),
  /** 主办方修改之后重新检查，发布前只读。 */
  presetStatus: query(ActivityPresetInput, ActivityPresetStatus),
  /** 仅两场的共同创建者可将板块设置复制到新建空场。 */
  copyConfiguration: method(ActivityCopyInput, ActivityPresetStatus, 15_000),
  /** 核实日程变更、组队和板块举报处理结果是否仍可查看。 */
  notificationTarget: NOTIFICATION_TARGET,
  /** 主办方看的各板块总数和可导出的表；user_id 不是主办方时拒绝 */
  report: query(
    z.object({ event_id: Uuid, user_id: Uuid }),
    z.object({ sections: z.array(ReportSection), tables: z.array(internalTable) }),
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

export * from "./activity-cards";
