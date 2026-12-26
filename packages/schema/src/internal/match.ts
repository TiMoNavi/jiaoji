/** 只核验这一条推荐是否由本人在本场看到，不返回人物、理由或个人资料。 */
import { z } from "zod";
import { Uuid } from "../common";
import { query } from "./common";

export const MATCH_INTERNAL = {
  recommendationSource: query(
    z.strictObject({ event_id: Uuid, user_id: Uuid, target_id: Uuid, recommendation_id: Uuid }),
    z.strictObject({ available: z.boolean() }),
  ),
};
