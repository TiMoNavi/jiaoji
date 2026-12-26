import { z } from "zod";
import { Uuid } from "../common";
import { NotificationSummary, NotificationTarget } from "../notify";
import { query } from "./common";

export const NOTIFY_INTERNAL = {
  summary: query(z.object({ event_id: Uuid, user_id: Uuid }), NotificationSummary),
};

/** 业务服务判断目标对当前用户是否仍可用，通知服务不读取业务表。 */
export const NOTIFICATION_TARGET = query(
  NotificationTarget.extend({ user_id: Uuid }),
  z.object({ available: z.boolean() }),
);
