import { z } from "zod";
import { Uuid } from "../common";
import {
  NotificationOpen,
  NotificationPage,
  NotificationSummary,
  NotificationTarget,
} from "../notify";
import { Done, method, query } from "./common";

const recipient = z.strictObject({ user_id: Uuid, event_id: Uuid });
export const IntroductionNotice = z.strictObject({
  kind: z.enum(["introduction", "introduction_result"]),
  target_id: Uuid,
  version: z.int().positive(),
});
export type IntroductionNotice = z.infer<typeof IntroductionNotice>;
const checked = recipient.extend({ confirmed: z.array(IntroductionNotice) });
export const NOTIFY_INTERNAL = {
  summary: query(
    recipient.extend({ confirmed: z.array(IntroductionNotice).optional() }),
    NotificationSummary,
  ),
};

/** 按当前收件人筛选，入口逐批核对。内部目标不等于可交给浏览器的字段。 */
export const NOTIFY_READ = {
  targets: query(
    recipient.extend({ id: Uuid.optional() }),
    z.strictObject({ targets: z.array(IntroductionNotice) }),
  ),
  page: query(
    checked.extend({ limit: z.int().min(1).max(50).optional(), cursor: Uuid.optional() }),
    NotificationPage,
  ),
  open: query(checked.extend({ id: Uuid }), NotificationOpen),
};
const queued = IntroductionNotice.extend({
  source_id: z.string().min(1),
  revision: z.int().nonnegative(),
  event_id: Uuid,
  user_id: Uuid,
});
/** 只有联系方式进程能核定延迟投递，不提供标题、正文或地址。 */
export const NOTIFY_DELIVERY = {
  deliveryCandidate: query(z.strictObject({}), z.strictObject({ job: queued.nullable() })),
  settleDelivery: method(
    queued.extend({ status: z.enum(["available", "expired", "retry"]) }),
    Done,
  ),
};

/** 业务服务判断目标对当前用户是否仍可用，通知服务不读取业务表。 */
export const NOTIFICATION_TARGET = query(
  NotificationTarget.extend({ user_id: Uuid }),
  z.object({ available: z.boolean(), instance_id: Uuid.optional() }),
);
