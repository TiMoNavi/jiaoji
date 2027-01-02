import {
  findBlock,
  outboxMessage,
  type BlockDescription,
  type DirectNotificationKind,
} from "@jiaoji/schema";
import { windowApproved } from "./external/policy";
import { isUpcoming } from "./opening";
import type { Row } from "./service/types";

type Candidate = Pick<Row, "open" | "kind" | "config" | "kindVersion">;

/** 只有主办方已明确确认的、可立即查阅的内容才允许向本场成员发一次定式通知。 */
export function acceptsUpdates(
  row: Candidate,
  now: Date,
  definition: BlockDescription | undefined = findBlock(row.kind),
) {
  if (
    !row.open ||
    !definition ||
    definition.kind !== row.kind ||
    row.kindVersion !== definition.version
  )
    return false;
  if (!definition.notifications.includes("activity_update")) return false;
  const { config } = row;
  if (!config || typeof config !== "object" || !("notify" in config) || config.notify !== true)
    return false;
  if (definition.engine === "external" && !windowApproved(row.kind, config, row.kindVersion))
    return false;
  if (isUpcoming(config, now)) return false;
  if (!("closes_at" in config) || config.closes_at == null) return true;
  return typeof config.closes_at === "string" && Date.parse(config.closes_at) > now.getTime();
}

export function openingNotice(
  before: Pick<Row, "open">,
  next: Candidate,
  members: ReadonlyMap<string, unknown>,
  now: Date,
) {
  if (before.open || !acceptsUpdates(next, now)) return;
  return { kind: "activity_update" as const, recipients: [...members.keys()] };
}

/** 只保存开放当时已在场的人。小批投递让每一批都能在写入前重新核对权限。 */
export function noticeBatches(
  row: Pick<Row, "eventId" | "id" | "version">,
  send: { kind: DirectNotificationKind; recipients: string[] },
  now: Date,
) {
  const size = send.kind === "activity_update" ? 8 : 5000;
  const recipients = [...new Set(send.recipients)];
  const messages = [];
  for (let offset = 0; offset < recipients.length; offset += size) {
    messages.push(
      outboxMessage("notification.requested", row.eventId, {
        event_id: row.eventId,
        kind: send.kind,
        target_id: row.id,
        version: row.version,
        recipient_ids: recipients.slice(offset, offset + size),
        occurred_at: now.toISOString(),
      }),
    );
  }
  return messages;
}
