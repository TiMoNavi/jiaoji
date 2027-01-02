import type { CONTACT_INTERNAL, InternalApi, NOTIFY_DELIVERY } from "@jiaoji/schema";

type Delivery = InternalApi<typeof NOTIFY_DELIVERY>;
type Check = InternalApi<typeof CONTACT_INTERNAL>["notificationTarget"];

/** 通知只带收件人、场次与原始版本。核验故障不能当成已经撤回。 */
export async function deliverIntroduction(queue: Delivery, verify: Check) {
  const { job } = await queue.deliveryCandidate({});
  if (!job) return 0;
  const { kind, event_id, user_id, target_id, version } = job;
  let status: "available" | "expired" | "retry";
  try {
    const result = await verify({ kind, event_id, user_id, target_id, version });
    status =
      result.available === true ? "available" : result.available === false ? "expired" : "retry";
  } catch {
    status = "retry";
  }
  await queue.settleDelivery({ ...job, status });
  return 1;
}
