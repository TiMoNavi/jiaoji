import type { PlazaRuntime } from "./runtime";
import type { EventPost, PostFilter, PostPage } from "@jiaoji/schema";
import { access, post } from "./access";
import { eventPosts } from "../db";
import { and, desc, eq, isNull } from "drizzle-orm";
import { PAGE_SIZE } from "./limits";
import { present, presentOne } from "./presentation";

export async function posts(
  runtime: PlazaRuntime,
  eventId: string,
  userId: string,
  cursor?: string,
  filter: PostFilter = {},
): Promise<PostPage> {
  const { db } = runtime;

  const rights = await access(runtime, eventId, userId);
  const offset = Math.max(0, Number.parseInt(cursor ?? "0", 10) || 0);
  const rows = await db
    .select()
    .from(eventPosts)
    .where(
      and(
        eq(eventPosts.eventId, eventId),
        eq(eventPosts.instanceId, rights.instanceId),
        isNull(eventPosts.hiddenAt),
        filter.kind ? eq(eventPosts.kind, filter.kind) : undefined,
        filter.mine ? eq(eventPosts.authorId, userId) : undefined,
      ),
    )
    .orderBy(desc(eventPosts.pinned), desc(eventPosts.createdAt), desc(eventPosts.id))
    .limit(PAGE_SIZE + 1)
    .offset(offset);
  const page = rows.slice(0, PAGE_SIZE);
  return {
    items: await present(runtime, eventId, userId, rights, page),
    next_cursor: rows.length > PAGE_SIZE ? String(offset + PAGE_SIZE) : null,
  };
}

export async function getPost(
  runtime: PlazaRuntime,
  eventId: string,
  userId: string,
  postId: string,
): Promise<EventPost> {
  const rights = await access(runtime, eventId, userId);
  return presentOne(
    runtime,
    eventId,
    userId,
    rights,
    await post(runtime, eventId, postId, rights.instanceId),
  );
}
