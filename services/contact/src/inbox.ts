/** 收件箱按请求方向展示名片，只为已同意的请求读取交换渠道。 */
import type { Db } from "@jiaoji/db";
import type { IDENTITY_INTERNAL, InternalApi } from "@jiaoji/schema";
import { and, desc, eq } from "drizzle-orm";
import { contactAccessLog, contactChannels, contactGrants } from "./db";
import type { Sealer } from "./seal";

type IdentityCards = Pick<InternalApi<typeof IDENTITY_INTERNAL>, "cards">;
type Card = Awaited<ReturnType<IdentityCards["cards"]>>["cards"][number];
type Grant = typeof contactGrants.$inferSelect;

const summary = ({ id, message, status, createdAt }: Grant) => ({
  id,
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

async function connectedChannels(db: Db, sealer: Sealer, userId: string, ownerId: string) {
  const channels = await db
    .select({
      id: contactChannels.id,
      kind: contactChannels.kind,
      label: contactChannels.label,
      valueCiphertext: contactChannels.valueCiphertext,
    })
    .from(contactChannels)
    .where(and(eq(contactChannels.userId, ownerId), eq(contactChannels.audience, "connected")));
  for (const channel of channels) {
    await db.insert(contactAccessLog).values({
      viewerId: userId,
      ownerId,
      channelId: channel.id,
      context: "contact_grant",
    });
  }
  return channels.flatMap((channel) =>
    channel.valueCiphertext
      ? [
          {
            kind: channel.kind,
            label: channel.label ?? "",
            value: sealer.open(channel.valueCiphertext),
          },
        ]
      : [],
  );
}

async function requests(db: Db, identity: IdentityCards, userId: string) {
  const incomingGrants = await db
    .select()
    .from(contactGrants)
    .where(eq(contactGrants.targetId, userId))
    .orderBy(desc(contactGrants.createdAt));
  const outgoingGrants = await db
    .select()
    .from(contactGrants)
    .where(eq(contactGrants.requesterId, userId))
    .orderBy(desc(contactGrants.createdAt));
  const found = await identity.cards({
    ids: [
      ...incomingGrants.map((grant) => grant.requesterId),
      ...outgoingGrants.map((grant) => grant.targetId),
    ],
  });
  const cards = new Map(found.cards.map((card) => [card.id, card]));
  return {
    rows: incomingRows(incomingGrants, cards),
    outgoing: outgoingRows(outgoingGrants, cards),
  };
}

export async function readInbox(db: Db, identity: IdentityCards, sealer: Sealer, userId: string) {
  const { rows, outgoing } = await requests(db, identity, userId);
  const outgoingView = sentRequests(outgoing);
  const accepted = acceptedRequests(rows, outgoing);
  const contacts = await Promise.all(
    accepted.map(async (grant) => ({
      grant_id: grant.grant_id,
      user_id: grant.user_id,
      name: grant.name,
      channels: await connectedChannels(db, sealer, userId, grant.user_id),
    })),
  );
  const incoming = receivedRequests(rows);
  return { incoming, outgoing: outgoingView, contacts };
}
