import type { PlazaRuntime } from "./runtime";
import { eventPostComments, eventPostImages, eventPostLikes, eventPosts } from "../db";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { EventPost, EventRole, PlazaAuthor, PostKind } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { access, canPublish, type PlazaAccess } from "./access";
import type { PostRow } from "./types";

async function postDetails(runtime: PlazaRuntime, ids: string[], instanceId: string) {
  const { db } = runtime;

  const images = await db
    .select({
      id: eventPostImages.id,
      postId: eventPostImages.postId,
      width: eventPostImages.width,
      height: eventPostImages.height,
    })
    .from(eventPostImages)
    .where(and(inArray(eventPostImages.postId, ids), eq(eventPostImages.instanceId, instanceId)))
    .orderBy(asc(eventPostImages.position));
  const commentCounts = await db
    .select({ postId: eventPostComments.postId, n: sql<number>`count(*)::int` })
    .from(eventPostComments)
    .where(inArray(eventPostComments.postId, ids))
    .groupBy(eventPostComments.postId);
  const likes = await db
    .select({ postId: eventPostLikes.postId, userId: eventPostLikes.userId })
    .from(eventPostLikes)
    .where(inArray(eventPostLikes.postId, ids));
  return { images, commentCounts, likes };
}

/** 一批人的昵称、主页地址和在本场的身份 */
export async function authorsOf(runtime: PlazaRuntime, eventId: string, ids: string[]) {
  const { cardsOf, signups } = runtime;

  const map = new Map<string, PlazaAuthor>();
  if (!ids.length) return map;
  const cards = await cardsOf(ids);
  const { roles } = await signups.roles({ event_id: eventId, ids });
  const roleOf = new Map(roles.map((row) => [row.id, row.role]));
  for (const card of cards.values()) {
    map.set(card.id, {
      handle: card.handle,
      display_name: card.displayName,
      role: (roleOf.get(card.id) ?? "member") as EventRole,
    });
  }
  return map;
}

/** 跨服务读取作者可能耗时。返回前再核对，避免把已撤下或已替换的内容带回。 */
async function visibleRows(
  runtime: PlazaRuntime,
  eventId: string,
  rows: PostRow[],
  instanceId: string,
) {
  const current = await runtime.db
    .select({ id: eventPosts.id, version: eventPosts.version })
    .from(eventPosts)
    .where(
      and(
        eq(eventPosts.eventId, eventId),
        eq(eventPosts.instanceId, instanceId),
        isNull(eventPosts.hiddenAt),
        inArray(
          eventPosts.id,
          rows.map((row) => row.id),
        ),
      ),
    );
  return rows.filter((row) =>
    current.some((item) => item.id === row.id && item.version === row.version),
  );
}

export async function presentOne(
  runtime: PlazaRuntime,
  eventId: string,
  viewerId: string,
  rights: PlazaAccess,
  row: PostRow,
) {
  const [item] = await present(runtime, eventId, viewerId, rights, [row]);
  if (!item) throw new AppError("not_found", "这条帖子已变化，请刷新后查看");
  return item;
}

export async function present(
  runtime: PlazaRuntime,
  eventId: string,
  viewerId: string,
  rights: PlazaAccess,
  rows: PostRow[],
): Promise<EventPost[]> {
  const { unknownAuthor } = runtime;

  if (!rows.length) return [];
  const ids = rows.map((row) => row.id);
  const authors = await authorsOf(runtime, eventId, [...new Set(rows.map((row) => row.authorId))]);
  const { images, commentCounts, likes } = await postDetails(runtime, ids, rights.instanceId);
  const current = await visibleRows(runtime, eventId, rows, rights.instanceId);
  const latest = await access(runtime, eventId, viewerId);
  if (latest.instanceId !== rights.instanceId)
    throw new AppError("not_found", "相册来源已改变，请重新打开");
  return current.map((row) => ({
    id: row.id,
    kind: row.kind as PostKind,
    author: authors.get(row.authorId) ?? unknownAuthor,
    body: row.body,
    images: images
      .filter((image) => image.postId === row.id)
      .map((image) => ({ id: image.id, width: image.width, height: image.height })),
    pinned: row.pinned,
    created_at: row.createdAt.toISOString(),
    edited_at: row.editedAt?.toISOString() ?? null,
    comment_count: commentCounts.find((count) => count.postId === row.id)?.n ?? 0,
    like_count: likes.filter((like) => like.postId === row.id).length,
    liked: likes.some((like) => like.postId === row.id && like.userId === viewerId),
    can_edit: row.authorId === viewerId && canPublish(latest, row.kind),
    can_delete: latest.organizer || row.authorId === viewerId,
    can_pin: latest.organizer,
  }));
}
