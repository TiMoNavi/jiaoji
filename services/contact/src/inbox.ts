/** 收件箱按请求方向展示名片，只为已同意的请求读取交换渠道。 */
import type { Db } from "@jiaoji/db";
import { access, inScope, running, type Directory } from "./scope";
import { and, desc, eq, gt, inArray, isNull, or } from "drizzle-orm";
import { contactAccessLog, contactChannels, contactGrants } from "./db";
import type { Sealer } from "./seal";

type IdentityCards = Directory["identity"];
type Card = Awaited<ReturnType<IdentityCards["cards"]>>["cards"][number];
type Grant = typeof contactGrants.$inferSelect;

const summary = ({ id, message, status, createdAt, eventId }: Grant) => ({
  id,
  event_id: eventId,
  message,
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
  // 被忽略时只给发起人保留“已发送”，不透露对方的选择。
  return outgoing.map(({ avatarUpdatedAt, ...row }) => ({
    ...row,
    avatar_url: avatarUrl(row.targetHandle, avatarUpdatedAt),
    status: row.status === "ignored" ? "sent" : row.status,
  }));
}

function acceptedRequests(rows: Incoming, outgoing: Outgoing) {
  return [
    ...rows
      .filter((row) => row.status === "accepted")
      .map((row) => ({
        grant_id: row.id,
        user_id: row.requesterId,
        name: row.requesterName,
      })),
    ...outgoing
      .filter((row) => row.status === "accepted")
      .map((row) => ({
        grant_id: row.id,
        user_id: row.targetId,
        name: row.targetName,
      })),
  ];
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

async function readGrants(db: Db, directory: Directory, userId: string) {
  const owned = or(eq(contactGrants.targetId, userId), eq(contactGrants.requesterId, userId));
  const pairs = await db
    .select({
      id: contactGrants.id,
      eventId: contactGrants.eventId,
      requesterId: contactGrants.requesterId,
      targetId: contactGrants.targetId,
    })
    .from(contactGrants)
    .where(owned);
  const scope = await access(directory, pairs);
  const grants = await db
    .select()
    .from(contactGrants)
    .where(
      and(
        owned,
        inArray(
          contactGrants.id,
          pairs.map(({ id }) => id),
        ),
        isNull(contactGrants.revokedAt),
      ),
    )
    .orderBy(desc(contactGrants.createdAt));
  return { scope, grants };
}

async function requests(db: Db, directory: Directory, userId: string) {
  const { scope, grants } = await readGrants(db, directory, userId);
  const current = grants.filter(
    (grant) =>
      inScope(scope, grant) && (grant.status !== "pending" || running(scope, grant.eventId)),
  );
  // 双方已同意的独立联系不依赖旧活动资格，不带出该场正文。
  const connected = grants.filter(
    (grant) => grant.status === "accepted" && scope.cards.has(userId),
  );
  const incoming = (list: Grant[]) =>
    incomingRows(
      list.filter((row) => row.targetId === userId),
      scope.cards,
    );
  const outgoing = (list: Grant[]) =>
    outgoingRows(
      list.filter((row) => row.requesterId === userId),
      scope.cards,
    );
  return {
    rows: incoming(current),
    outgoing: outgoing(current),
    accepted: acceptedRequests(incoming(connected), outgoing(connected)),
  };
}

export async function readInbox(db: Db, directory: Directory, sealer: Sealer, userId: string) {
  const { rows, outgoing, accepted } = await requests(db, directory, userId);
  const outgoingView = sentRequests(outgoing);
  const contacts = await connectedContacts(db, userId, sealer, accepted);
  const incoming = receivedRequests(rows);
  return { incoming, outgoing: outgoingView, contacts };
}
