import { outbox, type Db } from "@jiaoji/db";
import {
  outboxMessage,
  type IDENTITY_INTERNAL,
  type InternalApi,
  type NotificationTarget,
  type SIGNUP_INTERNAL,
} from "@jiaoji/schema";
import { and, eq } from "drizzle-orm";
import { contactGrants } from "./db";

type Sources = {
  identity: Pick<InternalApi<typeof IDENTITY_INTERNAL>, "cards">;
  signups: Pick<InternalApi<typeof SIGNUP_INTERNAL>, "membership">;
};

type Input = NotificationTarget & { user_id: string };

// 只取状态和归属，通知无需读取介绍正文或任何联系渠道。
export const grantFields = {
  id: contactGrants.id,
  eventId: contactGrants.eventId,
  requesterId: contactGrants.requesterId,
  targetId: contactGrants.targetId,
  via: contactGrants.via,
  status: contactGrants.status,
  createdAt: contactGrants.createdAt,
  decidedAt: contactGrants.decidedAt,
  revokedAt: contactGrants.revokedAt,
};
type Grant = Pick<typeof contactGrants.$inferSelect, keyof typeof grantFields>;

function notice(grant: Grant) {
  if (!grant.eventId || grant.via !== "request" || grant.revokedAt) return null;
  const pending = grant.status === "pending";
  if (!pending && grant.status !== "accepted") return null;
  const at = pending ? grant.createdAt : grant.decidedAt;
  if (!at) return null;
  return {
    event_id: grant.eventId,
    kind: pending ? ("introduction" as const) : ("introduction_result" as const),
    target_id: grant.id,
    version: at.getTime(),
    recipient_ids: [pending ? grant.targetId : grant.requesterId],
    occurred_at: at.toISOString(),
  };
}

export async function queueIntroduction(tx: Pick<Db, "insert">, grant: Grant) {
  const request = notice(grant);
  if (!request) return;
  await tx
    .insert(outbox)
    .values(outboxMessage("notification.requested", request.event_id, request));
}

async function matchingGrant(db: Pick<Db, "select">, input: Input) {
  const [grant] = await db
    .select(grantFields)
    .from(contactGrants)
    .where(and(eq(contactGrants.id, input.target_id), eq(contactGrants.eventId, input.event_id)));
  if (!grant) return null;
  const target = notice(grant);
  if (!target || target.kind !== input.kind || target.version !== input.version) return null;
  if (target.recipient_ids[0] !== input.user_id) return null;
  return grant;
}

async function sameAdmission(
  signups: Sources["signups"],
  event_id: string,
  user_id: string,
  since: Date,
) {
  const { member } = await signups.membership({ event_id, user_id });
  return (
    member?.event_id === event_id &&
    member.state === "active" &&
    member.joined_at !== null &&
    Date.parse(member.joined_at) <= since.getTime()
  );
}

export async function canOpenIntroduction(db: Pick<Db, "select">, sources: Sources, input: Input) {
  if (input.kind !== "introduction" && input.kind !== "introduction_result") return false;
  const grant = await matchingGrant(db, input);
  if (!grant) return false;
  const ids = [grant.requesterId, grant.targetId];
  const [{ cards }, ...admitted] = await Promise.all([
    sources.identity.cards({ ids }),
    ...ids.map((id) => sameAdmission(sources.signups, input.event_id, id, grant.createdAt)),
  ]);
  if (!admitted.every(Boolean)) return false;
  if (!ids.every((id) => cards.some((card) => card.id === id && card.status === "active")))
    return false;
  // 外部核验期间可能已处理、撤销或注销，返回前再确认当前状态。
  return Boolean(await matchingGrant(db, input));
}
