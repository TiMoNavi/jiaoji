import type { PlazaRuntime } from "./runtime";
import { eventPostComments, eventPosts, events } from "../db";
import { and, eq, gt, sql } from "drizzle-orm";
import { AppError, redactContacts } from "@jiaoji/server";
import { resolveEventSettings } from "@jiaoji/schema";
import { memberCan } from "@jiaoji/policy";
import { HOUR } from "./limits";

/** 能进广场的人：已入场的成员和主办方。返回他是不是主办方，以及这场活动的板块设置 */
const PLACEHOLDER = /\[(?:CONTACT_[A-Z_]+\d*|手机号\d*|邮箱\d*|微信号\d*)\]/;

export async function access(
  runtime: PlazaRuntime,
  eventId: string,
  userId: string,
  section: "plaza" | "album" = "plaza",
) {
  const { db, signups } = runtime;

  const [event] = await db
    .select({ status: events.status, settings: events.settings })
    .from(events)
    .where(eq(events.id, eventId));
  if (!event || event.status !== "published") throw new AppError("not_found", "活动不存在");
  const settings = resolveEventSettings(event.settings);
  if (!settings.plaza.enabled || (section === "album" && !settings.album.enabled)) {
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

export async function post(runtime: PlazaRuntime, eventId: string, postId: string) {
  const { db } = runtime;

  const [row] = await db
    .select()
    .from(eventPosts)
    .where(and(eq(eventPosts.id, postId), eq(eventPosts.eventId, eventId)));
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
