import type { PostTransaction } from "./types";
import { eventPostImages, eventPosts } from "../db";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { AppError } from "@jiaoji/server";
import type { PlazaRuntime } from "./runtime";
import type { CreatePost, EventPost, UpdatePost } from "@jiaoji/schema";
import {
  access,
  lockPost,
  noContacts,
  post,
  recentCount,
  requirePublishing,
  visiblePost,
} from "./access";
import { POST_LIMIT } from "./limits";
import { presentOne } from "./presentation";
import { removeObjects } from "./media";
import { announce } from "./notifications";

async function verifyUploads(
  tx: PostTransaction,
  eventId: string,
  instanceId: string,
  userId: string,
  ids: string[],
) {
  if (ids.length) {
    const mine = await tx
      .select({ id: eventPostImages.id })
      .from(eventPostImages)
      .where(
        and(
          inArray(eventPostImages.id, ids),
          eq(eventPostImages.eventId, eventId),
          eq(eventPostImages.instanceId, instanceId),
          eq(eventPostImages.uploaderId, userId),
          isNull(eventPostImages.postId),
        ),
      )
      .orderBy(eventPostImages.id)
      .for("update");
    if (mine.length !== ids.length) {
      throw new AppError("validation_failed", "有图片已经失效，请重新上传");
    }
  }
}

async function updatePictures(
  tx: PostTransaction,
  eventId: string,
  instanceId: string,
  userId: string,
  postId: string,
  ids: string[],
) {
  const own = await tx
    .select({ id: eventPostImages.id, key: eventPostImages.storageKey })
    .from(eventPostImages)
    .where(and(eq(eventPostImages.postId, postId), eq(eventPostImages.instanceId, instanceId)))
    .orderBy(asc(eventPostImages.position));
  const fresh = ids.filter((id) => !own.some((image) => image.id === id));
  await verifyUploads(tx, eventId, instanceId, userId, fresh);
  const dropped = own.filter((image) => !ids.includes(image.id));
  const imagesChanged =
    dropped.length > 0 || fresh.length > 0 || own.some((image, i) => ids[i] !== image.id);
  if (dropped.length) {
    await tx.delete(eventPostImages).where(
      inArray(
        eventPostImages.id,
        dropped.map((image) => image.id),
      ),
    );
  }
  for (const [position, id] of ids.entries()) {
    await tx.update(eventPostImages).set({ postId, position }).where(eq(eventPostImages.id, id));
  }
  return { dropped, imagesChanged };
}

async function allowedToPost(
  runtime: PlazaRuntime,
  eventId: string,
  userId: string,
  input: CreatePost,
) {
  const rights = await access(runtime, eventId, userId);
  requirePublishing(rights, input.kind);
  noContacts(input.body);
  if ((await recentCount(runtime, "post", userId)) >= POST_LIMIT) {
    throw new AppError("rate_limited", "发得太频繁了，过一会儿再发");
  }
  return rights;
}

export async function createPost(
  runtime: PlazaRuntime,
  eventId: string,
  userId: string,
  input: CreatePost,
): Promise<EventPost> {
  const { db, clock } = runtime;

  const rights = await allowedToPost(runtime, eventId, userId, input);
  const row = await db.transaction(async (tx) => {
    const ids = [...new Set(input.image_ids)];
    const current = await access(runtime, eventId, userId, "posts", tx);
    requirePublishing(current, input.kind);
    await verifyUploads(tx, eventId, current.instanceId, userId, ids);
    const [created] = await tx
      .insert(eventPosts)
      .values({
        eventId,
        instanceId: current.instanceId,
        authorId: userId,
        kind: input.kind,
        body: input.body,
        createdAt: clock(),
      })
      .returning();
    for (const [position, id] of ids.entries()) {
      await tx
        .update(eventPostImages)
        .set({ postId: created!.id, position })
        .where(eq(eventPostImages.id, id));
    }
    await announce(tx, created!);
    return created!;
  });
  return presentOne(runtime, eventId, userId, rights, row);
}

/** 只有作者能改（主办方只能删、不能改别人的话）。改完后的图片列表以请求里的为准 */
export async function updatePost(
  runtime: PlazaRuntime,
  eventId: string,
  userId: string,
  postId: string,
  input: UpdatePost,
): Promise<EventPost> {
  const { db, clock } = runtime;

  const rights = await access(runtime, eventId, userId);
  const ids = [...new Set(input.image_ids)];
  const removed = await db.transaction(async (tx) => {
    const latest = await access(runtime, eventId, userId, "posts", tx);
    const current = await lockPost(tx, eventId, postId, latest.instanceId);
    if (current.authorId !== userId) throw new AppError("forbidden", "只能改自己的帖子");
    requirePublishing(latest, current.kind);
    noContacts(input.body);
    const { dropped, imagesChanged } = await updatePictures(
      tx,
      eventId,
      latest.instanceId,
      userId,
      postId,
      ids,
    );
    if (input.body !== current.body || imagesChanged) {
      const [updated] = await tx
        .update(eventPosts)
        .set({ body: input.body, editedAt: clock(), version: current.version + 1 })
        .where(eq(eventPosts.id, postId))
        .returning();
      await announce(tx, updated!);
    }
    return dropped.map((image) => image.key);
  });
  await removeObjects(runtime, removed);
  const updated = await post(runtime, eventId, postId, rights.instanceId);
  return presentOne(runtime, eventId, userId, rights, updated);
}

export async function deletePost(
  runtime: PlazaRuntime,
  eventId: string,
  userId: string,
  postId: string,
) {
  const { db } = runtime;

  const keys = await db.transaction(async (tx) => {
    const { organizer, instanceId } = await access(runtime, eventId, userId, "posts", tx);
    const row = await lockPost(tx, eventId, postId, instanceId);
    if (!organizer && row.authorId !== userId) {
      throw new AppError("forbidden", "只能删自己的帖子");
    }
    const images = await tx
      .select({ key: eventPostImages.storageKey })
      .from(eventPostImages)
      .where(eq(eventPostImages.postId, postId));
    await tx.delete(eventPosts).where(eq(eventPosts.id, postId));
    return images.map((image) => image.key);
  });
  await removeObjects(runtime, keys);
}

export async function pin(
  runtime: PlazaRuntime,
  eventId: string,
  userId: string,
  postId: string,
  pinned: boolean,
) {
  const { db } = runtime;

  return db.transaction(async (tx) => {
    const { organizer, instanceId } = await access(runtime, eventId, userId, "posts", tx);
    if (!organizer) throw new AppError("forbidden", "只有主办方能置顶");
    const [updated] = await tx
      .update(eventPosts)
      .set({ pinned })
      .where(visiblePost(eventId, postId, instanceId))
      .returning({ id: eventPosts.id });
    if (!updated) throw new AppError("not_found", "这条帖子不存在，或已被撤下");
    return { pinned };
  });
}
