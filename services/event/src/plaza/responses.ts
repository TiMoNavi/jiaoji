import type { PlazaRuntime } from "./runtime";
import {
  COMMENT_BODY_MAX,
  type CreateComment,
  type PostComment,
  type PostComments,
  type PostLike,
} from "@jiaoji/schema";
import { access, lockPost, noContacts, post, recentCount } from "./access";
import { eventPostComments, eventPostLikes } from "../db";
import { and, asc, eq, sql } from "drizzle-orm";
import { authorsOf } from "./presentation";
import { AppError } from "@jiaoji/server";
import { COMMENT_LIMIT } from "./limits";

export async function like(
  runtime: PlazaRuntime,
  eventId: string,
  userId: string,
  postId: string,
): Promise<PostLike> {
  const { db, clock } = runtime;

  return db.transaction(async (tx) => {
    const { instanceId } = await access(runtime, eventId, userId, "posts", tx);
    await lockPost(tx, eventId, postId, instanceId);
    const removed = await tx
      .delete(eventPostLikes)
      .where(and(eq(eventPostLikes.postId, postId), eq(eventPostLikes.userId, userId)))
      .returning({ postId: eventPostLikes.postId });
    if (!removed.length) {
      await tx
        .insert(eventPostLikes)
        .values({ postId, userId, createdAt: clock() })
        .onConflictDoNothing();
    }
    const [count] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(eventPostLikes)
      .where(eq(eventPostLikes.postId, postId));
    return { liked: !removed.length, like_count: count?.n ?? 0 };
  });
}

export async function comments(
  runtime: PlazaRuntime,
  eventId: string,
  userId: string,
  postId: string,
): Promise<PostComments> {
  const { db, unknownAuthor } = runtime;

  const { instanceId } = await access(runtime, eventId, userId);
  await post(runtime, eventId, postId, instanceId);
  const rows = await db
    .select()
    .from(eventPostComments)
    .where(eq(eventPostComments.postId, postId))
    .orderBy(asc(eventPostComments.createdAt), asc(eventPostComments.id));
  const authors = await authorsOf(runtime, eventId, [...new Set(rows.map((row) => row.authorId))]);
  await post(runtime, eventId, postId, instanceId);
  const { organizer } = await access(runtime, eventId, userId);
  return {
    items: rows.map((row) => ({
      id: row.id,
      author: authors.get(row.authorId) ?? unknownAuthor,
      body: row.body,
      created_at: row.createdAt.toISOString(),
      can_delete: organizer || row.authorId === userId,
    })),
  };
}

export async function addComment(
  runtime: PlazaRuntime,
  eventId: string,
  userId: string,
  postId: string,
  input: CreateComment,
): Promise<PostComment> {
  const { db, clock, unknownAuthor } = runtime;

  const { instanceId } = await access(runtime, eventId, userId);
  await post(runtime, eventId, postId, instanceId);
  if (input.body.length > COMMENT_BODY_MAX) {
    throw new AppError("validation_failed", "评论太长了");
  }
  noContacts(input.body);
  if ((await recentCount(runtime, "comment", userId)) >= COMMENT_LIMIT) {
    throw new AppError("rate_limited", "评论得太频繁了，过一会儿再试");
  }
  const [row] = await db.transaction(async (tx) => {
    await access(runtime, eventId, userId, "posts", tx);
    await lockPost(tx, eventId, postId, instanceId);
    return tx
      .insert(eventPostComments)
      .values({ postId, authorId: userId, body: input.body, createdAt: clock() })
      .returning();
  });
  const authors = await authorsOf(runtime, eventId, [userId]);
  await access(runtime, eventId, userId);
  return {
    id: row!.id,
    author: authors.get(userId) ?? unknownAuthor,
    body: row!.body,
    created_at: row!.createdAt.toISOString(),
    can_delete: true,
  };
}

export async function deleteComment(
  runtime: PlazaRuntime,
  eventId: string,
  userId: string,
  postId: string,
  commentId: string,
) {
  const { db } = runtime;

  await db.transaction(async (tx) => {
    const { organizer, instanceId } = await access(runtime, eventId, userId, "posts", tx);
    await lockPost(tx, eventId, postId, instanceId);
    const [row] = await tx
      .select()
      .from(eventPostComments)
      .where(and(eq(eventPostComments.id, commentId), eq(eventPostComments.postId, postId)));
    if (!row) throw new AppError("not_found", "这条评论不存在");
    if (!organizer && row.authorId !== userId) {
      throw new AppError("forbidden", "只能删自己的评论");
    }
    await tx.delete(eventPostComments).where(eq(eventPostComments.id, commentId));
  });
}
