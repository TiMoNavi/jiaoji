/** 人工发起的联系方式交换请求。AI 只起草来意，不具备发送请求的工具。 */
import { createIdentityApi } from "../account/public";
import { createEventApi } from "../events/public";
import type { EVENT_INTERNAL, IDENTITY_INTERNAL, InternalApi } from "@jiaoji/schema";
import { contactAccessLog, contactChannels, contactGrants } from "@jiaoji/db";
import type { Db } from "@jiaoji/db";
import { and, desc, eq } from "drizzle-orm";
import type { Context } from "hono";
import { z } from "zod";
import { AppError } from "../app";
import type { ApiModule } from "../app";
import { createSealer } from "../shared/seal";

const requestInput = z.object({
  target_id: z.string().uuid(),
  message: z.string().trim().min(1).max(500),
});

/** 发送介绍请求。忽略请求也只能在收件箱里由收件人操作。 */
export function createContactModule(
  db: Db,
  authenticate: (request: Request) => Promise<string | null>,
  origin: string,
  contactKey: string,
  {
    identity = createIdentityApi(db),
    events = createEventApi(db),
  }: {
    /** 单独部署时传远程客户端 */
    identity?: InternalApi<typeof IDENTITY_INTERNAL>;
    events?: InternalApi<typeof EVENT_INTERNAL>;
  } = {},
): ApiModule {
  const sealer = createSealer(contactKey);
  async function writer(c: Context) {
    if (c.req.header("Origin") !== origin) throw new AppError("forbidden", "请从本站页面提交");
    const userId = await authenticate(c.req.raw);
    if (!userId) throw new AppError("unauthorized", "请先登录");
    return userId;
  }

  return (api) => {
    api.get("/contacts/inbox", async (c) => {
      c.header("Cache-Control", "private, no-store");
      const userId = await authenticate(c.req.raw);
      if (!userId) throw new AppError("unauthorized", "请先登录");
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
      const summary = ({ id, message, status, createdAt }: (typeof incomingGrants)[number]) => ({
        id,
        message,
        status,
        createdAt,
      });
      const rows = incomingGrants.flatMap((grant) => {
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
      const outgoing = outgoingGrants.flatMap((grant) => {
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
      // 被忽略时只给发起人保留“已发送”，不透露对方的选择。
      const outgoingView = outgoing.map(({ avatarUpdatedAt, ...row }) => ({
        ...row,
        avatar_url: avatarUrl(row.targetHandle, avatarUpdatedAt),
        status: row.status === "ignored" ? "sent" : row.status,
      }));
      const accepted = [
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
      const contacts = await Promise.all(
        accepted.map(async (grant) => ({
          grant_id: grant.grant_id,
          user_id: grant.user_id,
          name: grant.name,
          channels: await (async () => {
            const channels = await db
              .select({
                id: contactChannels.id,
                kind: contactChannels.kind,
                label: contactChannels.label,
                valueCiphertext: contactChannels.valueCiphertext,
              })
              .from(contactChannels)
              .where(
                and(
                  eq(contactChannels.userId, grant.user_id),
                  eq(contactChannels.audience, "connected"),
                ),
              );
            for (const channel of channels) {
              await db.insert(contactAccessLog).values({
                viewerId: userId,
                ownerId: grant.user_id,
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
          })(),
        })),
      );
      function avatarUrl(handle: string | null, at: Date | null) {
        return handle && at ? `/api/avatars/${encodeURIComponent(handle)}?v=${at.getTime()}` : null;
      }
      const incoming = rows.map(({ avatarUpdatedAt, ...row }) => ({
        ...row,
        avatar_url: avatarUrl(row.requesterHandle, avatarUpdatedAt),
        profile_url: row.requesterHandle ? `/p/${encodeURIComponent(row.requesterHandle)}` : null,
      }));
      return c.json({ incoming, outgoing: outgoingView, contacts });
    });

    api.patch("/contacts/requests/:id", async (c) => {
      const userId = await writer(c);
      const id = z.string().uuid().safeParse(c.req.param("id"));
      if (!id.success) throw new AppError("not_found", "找不到这条请求");
      const input = z
        .object({ decision: z.enum(["accepted", "ignored"]) })
        .safeParse(await c.req.json().catch(() => null));
      if (!input.success)
        throw new AppError("validation_failed", "请选择同意或忽略", input.error.issues);
      const [grant] = await db
        .select()
        .from(contactGrants)
        .where(and(eq(contactGrants.id, id.data), eq(contactGrants.targetId, userId)))
        .limit(1);
      if (!grant) throw new AppError("not_found", "找不到这条请求");
      if (grant.status !== "pending") throw new AppError("conflict", "这条请求已经处理过了");
      await db
        .update(contactGrants)
        .set({ status: input.data.decision, decidedAt: new Date() })
        .where(eq(contactGrants.id, id.data));
      return c.json({ id: id.data, status: input.data.decision });
    });

    api.post("/contacts/requests", async (c) => {
      const requesterId = await writer(c);
      const input = requestInput.safeParse(await c.req.json().catch(() => null));
      if (!input.success)
        throw new AppError("validation_failed", "请检查介绍内容", input.error.issues);
      const { target_id: targetId, message } = input.data;
      if (targetId === requesterId) throw new AppError("bad_request", "不能向自己发送介绍请求");

      const target = (await identity.cards({ ids: [targetId] })).cards[0];
      if (!target || target.status !== "active") throw new AppError("not_found", "找不到这位成员");

      const { event_id: eventId } = await events.sharedEvent({ a: requesterId, b: targetId });
      if (!eventId) throw new AppError("forbidden", "只有同场活动成员可以发送介绍请求");
      const shared = { eventId };

      const pair = await db
        .select()
        .from(contactGrants)
        .where(
          and(eq(contactGrants.requesterId, requesterId), eq(contactGrants.targetId, targetId)),
        )
        .limit(1);
      const active = pair.find((row) => row.status === "pending" || row.status === "accepted");
      if (active) {
        c.header("Cache-Control", "no-store");
        return c.json({ id: active.id, status: active.status, already_sent: true });
      }
      const reverse = await db
        .select()
        .from(contactGrants)
        .where(
          and(
            eq(contactGrants.requesterId, targetId),
            eq(contactGrants.targetId, requesterId),
            eq(contactGrants.status, "pending"),
          ),
        )
        .limit(1);
      if (reverse[0]) throw new AppError("conflict", "对方已向你发出请求，请在收件箱中处理");

      const [grant] = await db
        .insert(contactGrants)
        .values({
          requesterId,
          targetId,
          eventId: shared.eventId,
          message,
          via: "request",
          status: "pending",
        })
        .returning({ id: contactGrants.id });
      c.header("Cache-Control", "no-store");
      return c.json({ id: grant!.id, status: "pending", already_sent: false }, 201);
    });
  };
}
