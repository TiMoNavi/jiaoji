import { z } from "zod";
import { Uuid } from "../../common";
export default {
  checked_in: z.boolean().optional(),
  /** 只有日程和环节编号同时相同，才能复用这个分场的到场记录。全场签到的 item_id 为 null。 */
  schedule_id: Uuid.optional(),
  item_id: Uuid.nullable().optional(),
};
