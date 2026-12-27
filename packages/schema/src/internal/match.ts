/** 本场推荐来源和匿名复盘。不返回配对、理由或个人资料。 */
import { z } from "zod";
import { Uuid } from "../common";
import { ReportSection } from "../report";
import { query } from "./common";

export const MATCH_INTERNAL = {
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
