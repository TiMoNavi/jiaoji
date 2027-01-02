import type { PostTransaction } from "./types";
import type { PlazaRuntime } from "./runtime";
import { eventPostComments, eventPosts, events } from "../db";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { AppError, redactContacts } from "@jiaoji/server";
import { resolveEventSettings } from "@jiaoji/schema";
import { memberCan } from "@jiaoji/policy";
import { HOUR } from "./limits";

const PLACEHOLDER = /\[(?:CONTACT_[A-Z_]+\d*|手机号\d*|邮箱\d*|微信号\d*)\]/;

/** 广场关闭后，已入场者仍可查看活动主页公告并跟进已有举报。 */
export async function access(
  runtime: PlazaRuntime,
  eventId: string,
  userId: string,
  section: "plaza" | "album" | "reports" | "home" = "plaza",
) {
  const { db, signups } = runtime;

  const [event] = await db
    .select({ status: events.status, settings: events.settings })
    .from(events)
    .where(eq(events.id, eventId));
  if (!event || event.status !== "published") throw new AppError("not_found", "活动不存在");
  const settings = resolveEventSettings(event.settings);
  if (
    (section === "plaza" || section === "album") &&
    (!settings.plaza.enabled || (section === "album" && !settings.album.enabled))
  ) {
    throw new AppError(
      "not_found",
      section === "album" ? "这场活动没有开启相册" : "这场活动没有开启广场",
    );
  }
  const { member } = await signups.membership({ event_id: eventId, user_id: userId });
  const organizer = memberCan(member, "manage");
  if (!organizer && member?.state !== "active") {
    throw new AppError("forbidden", "报名入场后才能看广场");
  }
  return { organizer, settings };
}

export type PlazaAccess = Awaited<ReturnType<typeof access>>;

export function canPublish({ organizer, settings }: PlazaAccess, kind: string) {
  return organizer || (kind === "post" && settings.plaza.posting === "members");
}

export function requirePublishing(rights: PlazaAccess, kind: string) {
  if (canPublish(rights, kind)) return;
  const message =
    kind === "announcement" ? "只有主办方能发公告" : "这场活动只有主办方能发帖，你可以评论和点赞";
  throw new AppError("forbidden", message);
}

export function visiblePost(eventId: string, postId: string) {
  return and(
    eq(eventPosts.id, postId),
    eq(eventPosts.eventId, eventId),
    isNull(eventPosts.hiddenAt),
  );
}

export async function lockPost(tx: PostTransaction, eventId: string, postId: string) {
  const [row] = await tx
    .select()
    .from(eventPosts)
    .where(visiblePost(eventId, postId))
    .for("update");
  if (!row) throw new AppError("not_found", "这条帖子不存在，或已被撤下");
  return row;
}

export async function post(runtime: PlazaRuntime, eventId: string, postId: string) {
  const { db } = runtime;

  const [row] = await db.select().from(eventPosts).where(visiblePost(eventId, postId));
  if (!row) throw new AppError("not_found", "这条帖子不存在，或已被删除");
  return row;
}

export async function recentCount(
  runtime: PlazaRuntime,
  table: "post" | "comment",
  userId: string,
) {
  const { clock, db } = runtime;

  const since = new Date(clock().getTime() - HOUR);
  const [row] =
    table === "post"
      ? await db
          .select({ n: sql<number>`count(*)::int` })
          .from(eventPosts)
          .where(and(eq(eventPosts.authorId, userId), gt(eventPosts.createdAt, since)))
      : await db
          .select({ n: sql<number>`count(*)::int` })
          .from(eventPostComments)
          .where(
            and(eq(eventPostComments.authorId, userId), gt(eventPostComments.createdAt, since)),
          );
  return row?.n ?? 0;
}

export function noContacts(text: string) {
  if (redactContacts(text).text !== text || PLACEHOLDER.test(text)) {
    throw new AppError(
      "validation_failed",
      "广场里不要写手机号、邮箱、微信号。联系方式请放在个人主页的“联系方式”里，由你决定给谁看",
    );
  }
}
