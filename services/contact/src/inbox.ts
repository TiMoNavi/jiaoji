/** 收件箱按请求方向展示名片，只为已同意的请求读取交换渠道。 */
import type { Db } from "@jiaoji/db";
import { access, actionable, inScope, type Directory } from "./scope";
import { and, desc, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import { contactAccessLog, contactChannels, contactGrants } from "./db";
import { pendingLimit } from "./limits";
import { grantFields } from "./notifications";
import { involving } from "./pending";
import type { Sealer } from "./seal";

type IdentityCards = Directory["identity"];
type Card = Awaited<ReturnType<IdentityCards["cards"]>>["cards"][number];
type Grant = Pick<
  typeof contactGrants.$inferSelect,
  keyof typeof grantFields | "message" | "recommendationId" | "supplemented"
>;

const summary = ({ id, message, supplemented, status, createdAt, eventId }: Grant) => ({
  id,
  event_id: eventId,
  message,
  supplemented,
  status,
  createdAt,
});

function incomingRows(incomingGrants: Grant[], cards: Map<string, Card>) {
  return incomingGrants.flatMap((grant) => {
    const card = cards.get(grant.requesterId);
    return card
      ? [
          {
            ...summary(grant),
            requesterId: grant.requesterId,
            targetId: grant.targetId,
            requesterName: card.displayName,
            requesterHandle: card.handle,
            avatarUpdatedAt: card.avatarUpdatedAt,
          },
        ]
      : [];
  });
}

function outgoingRows(outgoingGrants: Grant[], cards: Map<string, Card>) {
  return outgoingGrants.flatMap((grant) => {
    const card = cards.get(grant.targetId);
    return card
      ? [
          {
            ...summary(grant),
            targetId: grant.targetId,
            targetName: card.displayName,
            recommendation_id: grant.recommendationId,
            targetHandle: card.handle,
            avatarUpdatedAt: card.avatarUpdatedAt,
          },
        ]
      : [];
  });
}

type Incoming = ReturnType<typeof incomingRows>;
type Outgoing = ReturnType<typeof outgoingRows>;
function avatarUrl(handle: string | null, at: Date | null) {
  return handle && at ? `/api/avatars/${encodeURIComponent(handle)}?v=${at.getTime()}` : null;
}

function receivedRequests(rows: Incoming) {
  return rows.map(({ avatarUpdatedAt, ...row }) => ({
    ...row,
    avatar_url: avatarUrl(row.requesterHandle, avatarUpdatedAt),
    profile_url: row.requesterHandle ? `/p/${encodeURIComponent(row.requesterHandle)}` : null,
  }));
}

function sentRequests(outgoing: Outgoing) {
  // 被跳过的发件与待处理申请的回执完全相同。
  return outgoing.map(({ avatarUpdatedAt, ...row }) => ({
    ...row,
    avatar_url: avatarUrl(row.targetHandle, avatarUpdatedAt),
    status: row.status === "ignored" ? "pending" : row.status,
  }));
}

/** 独立联系只需双方账号有效。这里不读取旧活动的介绍正文或推荐来源。 */
function acceptedRequests(userId: string, grants: Grant[], cards: Map<string, Card>) {
  if (!cards.has(userId)) return [];
  return grants.flatMap((grant) => {
    if (grant.status !== "accepted") return [];
    const peer = grant.requesterId === userId ? grant.targetId : grant.requesterId;
    const card = cards.get(peer);
    return card ? [{ grant_id: grant.id, user_id: peer, name: card.displayName }] : [];
  });
}

type Accepted = ReturnType<typeof acceptedRequests>;
type Channel = { kind: string; label: string; value: string };

function exchangePair(userId: string) {
  return or(
    and(eq(contactGrants.requesterId, userId), eq(contactGrants.targetId, contactChannels.userId)),
    and(eq(contactGrants.targetId, userId), eq(contactGrants.requesterId, contactChannels.userId)),
  );
}

async function approvedChannels(db: Db, userId: string, grants: Accepted) {
  if (!grants.length) return [];
  return db
    .select({
      grantId: contactGrants.id,
      id: contactChannels.id,
      ownerId: contactChannels.userId,
      kind: contactChannels.kind,
      label: contactChannels.label,
      valueCiphertext: contactChannels.valueCiphertext,
    })
    .from(contactChannels)
    .innerJoin(contactGrants, exchangePair(userId))
    .where(
      and(
        inArray(
          contactGrants.id,
          grants.map((row) => row.grant_id),
        ),
        eq(contactGrants.status, "accepted"),
        isNull(contactGrants.revokedAt),
        eq(contactChannels.audience, "connected"),
        or(isNull(contactChannels.expiresAt), gt(contactChannels.expiresAt, new Date())),
      ),
    );
}

async function connectedContacts(db: Db, userId: string, sealer: Sealer, accepted: Accepted) {
  const channels = new Map<string, Channel[]>();
  const reads = [];
  for (const row of await approvedChannels(db, userId, accepted)) {
    if (!row.valueCiphertext) continue;
    const list = channels.get(row.grantId) ?? [];
    list.push({ kind: row.kind, label: row.label ?? "", value: sealer.open(row.valueCiphertext) });
    channels.set(row.grantId, list);
    reads.push({
      viewerId: userId,
      ownerId: row.ownerId,
      channelId: row.id,
      context: "contact_grant",
    });
  }
  if (reads.length) await db.insert(contactAccessLog).values(reads);
  return accepted.map((grant) => ({ ...grant, channels: channels.get(grant.grant_id) ?? [] }));
}

async function readGrants(db: Db, directory: Directory, userId: string, peerId?: string) {
  const visible = and(
    involving(userId, peerId),
    isNull(contactGrants.revokedAt),
    inArray(contactGrants.status, ["pending", "ignored", "accepted"]),
  );
  const pairs = await db
    .select({
      id: contactGrants.id,
      eventId: contactGrants.eventId,
      requesterId: contactGrants.requesterId,
      targetId: contactGrants.targetId,
    })
    .from(contactGrants)
    .where(visible);
  const scope = await access(directory, pairs);
  const retained = inArray(contactGrants.eventId, [...scope.rosters.keys()]);
  const grants = await db
    .select({
      ...grantFields,
      supplemented: contactGrants.supplemented,
      message: sql<string | null>`case when ${retained} then ${contactGrants.message} end`,
      recommendationId: sql<
        string | null
      >`case when ${retained} then ${contactGrants.recommendationId} end`,
    })
    .from(contactGrants)
    .where(
      and(
        visible,
        inArray(
          contactGrants.id,
          pairs.map(({ id }) => id),
        ),
      ),
    )
    .orderBy(desc(contactGrants.createdAt));
  return { scope, grants };
}

export async function readInbox(
  db: Db,
  directory: Directory,
  sealer: Sealer,
  userId: string,
  peerId?: string,
) {
  const { scope, grants } = await readGrants(db, directory, userId, peerId);
  const accepted = acceptedRequests(userId, grants, scope.cards);
  const contacts = await connectedContacts(db, userId, sealer, accepted);
  // 读渠道和记访问日志期间也可能跨过截止时刻。
  const current = grants.filter((grant) => {
    if (grant.status === "ignored" && grant.requesterId === userId)
      return actionable(scope, { ...grant, status: "pending" });
    return grant.status === "pending" ? actionable(scope, grant) : inScope(scope, grant);
  });
  const incoming = incomingRows(
    current.filter((row) => row.targetId === userId),
    scope.cards,
  );
  const outgoing = outgoingRows(
    current.filter((row) => row.requesterId === userId),
    scope.cards,
  );
  return {
    pending_limit: pendingLimit.parse(directory.pendingLimit),
    incoming: receivedRequests(incoming),
    outgoing: sentRequests(outgoing),
    contacts,
  };
}
