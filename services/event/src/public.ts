import { requireEditable } from "./service/access";
import { lockedBrief, lockedGate } from "./service/enrollment";
import { brief, gates, hosts } from "./service/views";
import type { CardReader } from "@jiaoji/server";
import type { createPlazaService } from "./plaza";
import type { createEventService } from "./service";
/** event 对其他模块开放的读接口（13 第 4 节）。其他模块不直接查它的表。 */
import type { EVENT_INTERNAL, EVENT_CHAT_INTERNAL, InternalApi } from "@jiaoji/schema";
import {
  eventChatEdits,
  eventPostComments,
  eventPostImages,
  eventPostLikes,
  eventPostReports,
  eventPosts,
  events,
} from "./db";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { outbox, type Db } from "@jiaoji/db";
import { outboxMessage, resolveEventSettings, widgetEntries } from "@jiaoji/schema";
import type { Transaction } from "./service/types";

/**
 * 删掉一个人在活动里留下的内容：帖子（连带其下的评论和图片）、评论、点赞、上传的图片。
 * 报名记录由 signup 服务删；他主办的活动保留，停止接收所有新报名（D66）。
 */
export async function eraseEventContent(
  db: Pick<Db, "select" | "delete" | "update" | "insert">,
  objects: { delete: (keys: string[]) => Promise<unknown> } | null,
  userId: string,
) {
  const posts = db
    .select({ id: eventPosts.id })
    .from(eventPosts)
    .where(eq(eventPosts.authorId, userId));
  const pictures = eventPostImages;
  const owned = or(eq(pictures.uploaderId, userId), inArray(pictures.postId, posts));
  const images = await db.select({ key: pictures.storageKey }).from(pictures).where(owned);
  if (images.length) {
    if (!objects) throw new Error("没有配置对象存储，广场图片删不掉");
    await objects.delete(images.map((image) => image.key));
  }
  await db.delete(pictures).where(owned);
  // 隐藏状态保存在帖子本身。注销后不再保留举报人或处理人身份。
  await db.delete(eventPostReports).where(eq(eventPostReports.reporterId, userId));
  await db
    .update(eventPostReports)
    .set({ decidedBy: null, decisionId: null })
    .where(eq(eventPostReports.decidedBy, userId));
  await db.delete(eventPostLikes).where(eq(eventPostLikes.userId, userId));
  await db.delete(eventChatEdits).where(eq(eventChatEdits.userId, userId));
  await db.delete(eventPostComments).where(eq(eventPostComments.authorId, userId));
  await db.delete(eventPosts).where(eq(eventPosts.authorId, userId));
  // 普通暂停仍允许名单直通。内部开关只由注销写入，不随公开设置返回或复制。
  const published = and(eq(events.createdBy, userId), eq(events.status, "published"));
  const open = sql`(not ${events.registrationPaused} or coalesce(${events.settings}->>'admissions_closed','') <> 'true')`;
  const settings = sql`${events.settings} || '{"admissions_closed":true}'::jsonb`;
  const rows = await db
    .update(events)
    .set({ registrationPaused: true, settings })
    .where(and(published, open))
    .returning({ event_id: events.id });
  const changed = rows.map((item) => outboxMessage("event.settings.changed", item.event_id, item));
  if (changed.length) await db.insert(outbox).values(changed);
}

/** 不依赖成员、名单或板块的底层活动读取。给同进程用例按需取值，无循环装配。 */
export function eventAccess(db: Db, cardsOf: CardReader) {
  return {
    gates: async (input: Parameters<typeof gates>[1]) => ({ events: await gates({ db }, input) }),
    brief: async (input: Parameters<typeof brief>[1]) => ({
      event: await brief({ db, cardsOf }, input),
    }),
    async draftBrief(eventId: string) {
      const [row] = await db
        .select({
          title: sql<string>`${events.info}->>'title'`,
          description: sql<string>`${events.info}->>'description'`,
        })
        .from(events)
        .where(and(eq(events.id, eventId), eq(events.status, "published")));
      return row
        ? [row.title, row.description].filter(Boolean).join("\n").slice(0, 1000)
        : undefined;
    },
    async widgetEntries(eventId: string, tx?: Transaction) {
      const [row] = await (tx ?? db)
        .select({ settings: events.settings })
        .from(events)
        .where(and(eq(events.id, eventId), eq(events.status, "published")));
      return row ? widgetEntries(resolveEventSettings(row.settings)) : [];
    },
    lockedGate,
    lockedBrief,
  };
}
export function eventHosts(
  db: Db,
  cardsOf: CardReader,
  signups: Parameters<typeof hosts>[0]["signups"],
): InternalApi<typeof EVENT_INTERNAL>["hosts"] {
  return ({ user_id, event_id }) => hosts({ db, cardsOf, signups }, user_id, event_id);
}

export function createEventApi(
  service: ReturnType<typeof createEventService>,
  plaza?: Pick<ReturnType<typeof createPlazaService>, "notificationTarget">,
) {
  const api: InternalApi<typeof EVENT_INTERNAL> = {
    retentionDue: (input) => service.retentionDue(input),
    notificationTarget: async (input) =>
      plaza ? plaza.notificationTarget(input) : { available: false },
    gates: async (input) => ({ events: await service.gates(input) }),
    brief: async (input) => ({ event: await service.brief(input) }),
    invite: async ({ code }) => ({ invite: await service.invite(code) }),
    memberHome: async ({ user_id, event_id }) => ({
      event: await service.memberHome(user_id, event_id),
    }),
    readPoster: async ({ user_id, event_id }) => ({
      poster_id: await service.readPoster(user_id, event_id),
    }),
    poster: async ({ user_id, event_id }) => ({
      poster_id: await service.posterOf(user_id, event_id),
    }),
    setPoster: ({ user_id, event_id, poster_id }) =>
      service.setPoster(user_id, event_id, poster_id),
    hosts: ({ user_id, event_id }) => service.hosts(user_id, event_id),
    context: async ({ event_id }) => ({ context: await service.context(event_id) }),
  };
  return { ...api, lockedGate, lockedBrief };
}

/** 对话服务核实会话，活动模块只接收具名调用并重新检查管理权。 */
export function createEventChatApi(
  service: ReturnType<typeof createEventService>,
): InternalApi<typeof EVENT_CHAT_INTERNAL> {
  return {
    async chatAccess({ user_id, event_id }) {
      requireEditable(await service.get(user_id, event_id));
      return {};
    },
    async createChatDraft({ user_id }) {
      return { event_id: (await service.create(user_id, {})).id };
    },
    chat: ({ user_id, event_id, conversation_id, decision }) =>
      service.chat(user_id, event_id, conversation_id, decision),
  };
}
