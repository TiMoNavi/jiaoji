import type { createEventService } from "./service";
/** event 对其他模块开放的读接口（13 第 4 节）。其他模块不直接查它的表。 */
import type { EVENT_INTERNAL, InternalApi } from "@jiaoji/schema";
import {
  eventChatEdits,
  eventPostComments,
  eventPostImages,
  eventPostLikes,
  eventPosts,
  events,
} from "./db";
import { or } from "drizzle-orm";
import { eventMembers } from "./db";
import { type Db } from "@jiaoji/db";
import { canInEvent, eventRoleOf } from "@jiaoji/policy";
import { and, eq, inArray } from "drizzle-orm";

export function createMembershipReader(db: Pick<Db, "select">) {
  return {
    /** 两个人都已入场的一场活动；没有则 null */
    async sharedEvent(a: string, b: string): Promise<string | null> {
      const mine = await db
        .select({ id: eventMembers.eventId })
        .from(eventMembers)
        .where(and(eq(eventMembers.userId, a), eq(eventMembers.state, "active")));
      if (!mine.length) return null;
      const [hit] = await db
        .select({ id: eventMembers.eventId })
        .from(eventMembers)
        .where(
          and(
            eq(eventMembers.userId, b),
            eq(eventMembers.state, "active"),
            inArray(
              eventMembers.eventId,
              mine.map((row) => row.id),
            ),
          ),
        )
        .limit(1);
      return hit?.id ?? null;
    },
    /** 在这场活动里的身份。和活动板块同一条规则：普通成员要已入场，且活动已发布 */
    async role(eventId: string, userId: string): Promise<"organizer" | "member" | null> {
      const [row] = await db
        .select({
          role: eventMembers.role,
          duties: eventMembers.duties,
          state: eventMembers.state,
          status: events.status,
        })
        .from(eventMembers)
        .innerJoin(events, eq(events.id, eventMembers.eventId))
        .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.userId, userId)));
      if (row?.role === "organizer") return "organizer";
      return row?.state === "active" && row.status === "published" ? eventRoleOf(row) : null;
    },
    /** 活动板块按这个判断能不能看、能做什么 */
    async standing(eventId: string, userId: string) {
      const [row] = await db
        .select({
          role: eventMembers.role,
          duties: eventMembers.duties,
          state: eventMembers.state,
          status: events.status,
        })
        .from(eventMembers)
        .innerJoin(events, eq(events.id, eventMembers.eventId))
        .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.userId, userId)));
      const owner = row?.role === "organizer";
      if (!row || (!owner && (row.state !== "active" || row.status !== "published"))) return null;
      return {
        role: eventRoleOf(row),
        participant: row.role === "member",
        onsite: canInEvent(row, "onsite"),
      };
    },
    /** 统计和导出：报过名的每个人（退出和移出的也算在记录里） */
    async report(eventId: string) {
      const [event] = await db.select().from(events).where(eq(events.id, eventId));
      const rows = await db.select().from(eventMembers).where(eq(eventMembers.eventId, eventId));
      return {
        title: event?.info.title ?? "",
        members: rows.map((row) => ({
          id: row.userId,
          state: row.state,
          organizer: row.role === "organizer",
          duties: row.duties,
          joined_at: row.joinedAt?.toISOString() ?? null,
        })),
      };
    },
    async roster(eventId: string) {
      const rows = await db
        .select({ id: eventMembers.userId, role: eventMembers.role })
        .from(eventMembers)
        .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.state, "active")));
      return rows.map((row) => ({ id: row.id, role: row.role as "organizer" | "member" }));
    },
    /** 一场活动里已入场的人 */
    async activeMemberIds(eventId: string): Promise<string[]> {
      const rows = await db
        .select({ userId: eventMembers.userId })
        .from(eventMembers)
        .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.state, "active")));
      return rows.map((row) => row.userId);
    },
  };
}

/**
 * 删掉一个人在活动里留下的内容：帖子（连带其下的评论和图片）、评论、点赞、上传的图片，
 * 以及他参加别人活动的成员记录。他主办的活动不随账号删除（13 第 12 节，待定）。
 */
export async function eraseEventContent(
  db: Pick<Db, "select" | "delete" | "update">,
  objects: { delete: (keys: string[]) => Promise<unknown> } | null,
  userId: string,
) {
  const posts = db
    .select({ id: eventPosts.id })
    .from(eventPosts)
    .where(eq(eventPosts.authorId, userId));
  const images = await db
    .select({ key: eventPostImages.storageKey })
    .from(eventPostImages)
    .where(or(eq(eventPostImages.uploaderId, userId), inArray(eventPostImages.postId, posts)));
  if (images.length) {
    if (!objects) throw new Error("没有配置对象存储，广场图片删不掉");
    await objects.delete(images.map((image) => image.key));
  }
  await db
    .delete(eventPostImages)
    .where(or(eq(eventPostImages.uploaderId, userId), inArray(eventPostImages.postId, posts)));
  await db.delete(eventPostLikes).where(eq(eventPostLikes.userId, userId));
  await db.delete(eventChatEdits).where(eq(eventChatEdits.userId, userId));
  await db.delete(eventPostComments).where(eq(eventPostComments.authorId, userId));
  await db.delete(eventPosts).where(eq(eventPosts.authorId, userId));
  const owned = db.select({ id: events.id }).from(events).where(eq(events.createdBy, userId));
  const joined = await db
    .select({ eventId: eventMembers.eventId })
    .from(eventMembers)
    .where(eq(eventMembers.userId, userId));
  const mine = new Set((await owned).map((row) => row.id));
  const leaving = joined.map((row) => row.eventId).filter((id) => !mine.has(id));
  if (leaving.length) {
    await db
      .delete(eventMembers)
      .where(and(eq(eventMembers.userId, userId), inArray(eventMembers.eventId, leaving)));
  }
}

export function createEventApi(
  db: Db,
  service: ReturnType<typeof createEventService>,
): InternalApi<typeof EVENT_INTERNAL> {
  const reader = createMembershipReader(db);
  return {
    join: async ({ user_id, code }) => ({ state: (await service.join(user_id, code)).state }),
    brief: async (input) => ({ event: await service.brief(input) }),
    report: ({ event_id }) => reader.report(event_id),
    async admit({ event_id, user_id, duties }) {
      await service.admit(user_id, event_id, duties);
      return {};
    },
    sharedEvent: async ({ a, b }) => ({ event_id: await reader.sharedEvent(a, b) }),
    activeMembers: async ({ event_id }) => ({ ids: await reader.activeMemberIds(event_id) }),
    role: async ({ event_id, user_id }) => ({ role: await reader.role(event_id, user_id) }),
    standing: async ({ event_id, user_id }) => ({
      standing: await reader.standing(event_id, user_id),
    }),
    roster: async ({ event_id }) => ({ members: await reader.roster(event_id) }),
    hosts: ({ user_id, event_id }) => service.hosts(user_id, event_id),
    matchEvent: async ({ user_id }) => ({ event_id: await service.matchEventId(user_id) }),
    context: async ({ event_id }) => ({ context: await service.context(event_id) }),
    currentEvent: async ({ user_id }) => ({ event_id: await service.currentEventId(user_id) }),
  };
}
