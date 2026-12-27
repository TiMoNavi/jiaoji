/** 仅供核验本场推荐、会话与匿名汇总，不返回配对、理由或个人资料。 */
import { z } from "zod";
import { Uuid } from "../common";
import { ReportSection } from "../report";
import { query } from "./common";

export const MATCH_INTERNAL = {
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
    z.strictObject({ event_id: Uuid, user_id: Uuid, target_id: Uuid, recommendation_id: Uuid }),
    z.strictObject({ available: z.boolean() }),
  ),
};
