/** 按调用方隔离推荐复核、起草材料、图表与匿名汇总。 */
import { z } from "zod";
import { Uuid } from "../common";
import { ReportSection } from "../report";
import { ApplicationSource, ApplicationTopics } from "../people-drafts";
import { SkillChart, SkillChartRef } from "../skill-chart";
import { query } from "./common";
import { RecommendationRef, RecommendationProof } from "./introduction";

const lines = z.array(z.string().trim().min(1).max(500)).min(1).max(12);
export const MATCH_INTERNAL = {
  /** 仅供独立起草。各自站在对方立场取原话，不返回仅排序事实或联系方式。 */
  applicationFacts: query(
    ApplicationSource.safeExtend({ user_id: Uuid }),
    z.strictObject({
      mine: lines,
      theirs: lines,
      revision: z.string().min(1).max(256),
      topics: ApplicationTopics.optional(),
    }),
    15_000,
  ),
  /** 调用方另从当前登录状态取得本人。图表的人员与数据在打开时重新核对。 */
  skillChart: query(z.strictObject({ user_id: Uuid, chart: SkillChartRef }), SkillChart, 15_000),
  /** 历史交付过找人结果时必须仍有有效证据。expected_ids 只包含候选人的用户编号。 */
  sessionVisible: query(
    z.strictObject({
      event_id: Uuid,
      user_id: Uuid,
      session_id: Uuid,
      expected_ids: z.array(Uuid).max(300),
      require_history: z.boolean(),
    }),
    z.strictObject({ visible: z.boolean() }),
  ),
  /** 仅管理员可读。按本次入场去重并保护小分组后再返回匿名结果。 */
  feedbackSummary: query(
    z.strictObject({ event_id: Uuid, user_id: Uuid }),
    z.strictObject({ sections: z.array(ReportSection) }),
    15_000,
  ),
  recommendationSource: query(
    RecommendationRef,
    z.strictObject({
      available: z.boolean(),
      proof: RecommendationProof.nullable().optional(),
    }),
  ),
};
