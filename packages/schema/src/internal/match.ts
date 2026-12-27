/** 核验本人在本场收到的推荐和会话是否仍可见，不返回人物、理由或个人资料。 */
import { z } from "zod";
import { Uuid } from "../common";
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
  recommendationSource: query(
    z.strictObject({ event_id: Uuid, user_id: Uuid, target_id: Uuid, recommendation_id: Uuid }),
    z.strictObject({ available: z.boolean() }),
  ),
};
