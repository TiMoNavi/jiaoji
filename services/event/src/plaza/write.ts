import type { Db } from "@jiaoji/db";
import { eventPostImages, eventPosts } from "../db";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { AppError } from "@jiaoji/server";
import type { PlazaRuntime } from "./runtime";
import type { CreatePost, EventPost, UpdatePost } from "@jiaoji/schema";
import { access, noContacts, post, recentCount } from "./access";
import { POST_LIMIT } from "./limits";
import { present } from "./presentation";
import { removeObjects } from "./media";

type PostTransaction = Parameters<Parameters<Db["transaction"]>[0]>[0];

async function verifyUploads(tx: PostTransaction, eventId: string, userId: string, ids: string[]) {
  if (ids.length) {
    const mine = await tx
      .select({ id: eventPostImages.id })
      .from(eventPostImages)
      .where(
        and(
          inArray(eventPostImages.id, ids),
          eq(eventPostImages.eventId, eventId),
          eq(eventPostImages.uploaderId, userId),
          isNull(eventPostImages.postId),
        ),
      );
    if (mine.length !== ids.length) {
      throw new AppError("validation_failed", "有图片已经失效，请重新上传");
    }
  }
}

async function updatePictures(
  tx: PostTransaction,
  eventId: string,
  userId: string,
  postId: string,
  ids: string[],
) {
  const own = await tx
    .select({ id: eventPostImages.id, key: eventPostImages.storageKey })
    .from(eventPostImages)
    .where(eq(eventPostImages.postId, postId))
    .orderBy(asc(eventPostImages.position));
  const fresh = ids.filter((id) => !own.some((image) => image.id === id));
  await verifyUploads(tx, eventId, userId, fresh);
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
  const { organizer, settings } = await access(runtime, eventId, userId);
  if (input.kind === "announcement" && !organizer) {
    throw new AppError("forbidden", "只有主办方能发公告");
  }
  if (!organizer && settings.plaza.posting === "organizer") {
    throw new AppError("forbidden", "这场活动只有主办方能发帖，你可以评论和点赞");
  }
  noContacts(input.body);
  if ((await recentCount(runtime, "post", userId)) >= POST_LIMIT) {
    throw new AppError("rate_limited", "发得太频繁了，过一会儿再发");
  }
  return organizer;
}
export async function createPost(
  runtime: PlazaRuntime,
  eventId: string,
  userId: string,
  input: CreatePost,
): Promise<EventPost> {
  const { db, clock } = runtime;

  const organizer = await allowedToPost(runtime, eventId, userId, input);
  const row = await db.transaction(async (tx) => {
    const ids = [...new Set(input.image_ids)];
    await verifyUploads(tx, eventId, userId, ids);
    const [created] = await tx
      .insert(eventPosts)
      .values({
        eventId,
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
    return created!;
  });
  const [item] = await present(runtime, eventId, userId, organizer, [row]);
  return item!;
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

  const { organizer } = await access(runtime, eventId, userId);
  const current = await post(runtime, eventId, postId);
  if (current.authorId !== userId) throw new AppError("forbidden", "只能改自己的帖子");
  noContacts(input.body);
  const ids = [...new Set(input.image_ids)];
  const removed = await db.transaction(async (tx) => {
    const { dropped, imagesChanged } = await updatePictures(tx, eventId, userId, postId, ids);
    if (input.body !== current.body || imagesChanged) {
      await tx
        .update(eventPosts)
        .set({ body: input.body, editedAt: clock() })
        .where(eq(eventPosts.id, postId));
    }
    return dropped.map((image) => image.key);
  });
  await removeObjects(runtime, removed);
  const [item] = await present(runtime, eventId, userId, organizer, [
    await post(runtime, eventId, postId),
  ]);
  return item!;
}

export async function deletePost(
  runtime: PlazaRuntime,
  eventId: string,
  userId: string,
  postId: string,
) {
  const { db } = runtime;

  const { organizer } = await access(runtime, eventId, userId);
  const row = await post(runtime, eventId, postId);
  if (!organizer && row.authorId !== userId) {
    throw new AppError("forbidden", "只能删自己的帖子");
  }
  const keys = (
    await db
      .select({ key: eventPostImages.storageKey })
      .from(eventPostImages)
      .where(eq(eventPostImages.postId, postId))
  ).map((image) => image.key);
  await db.delete(eventPosts).where(eq(eventPosts.id, postId));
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

  const { organizer } = await access(runtime, eventId, userId);
  if (!organizer) throw new AppError("forbidden", "只有主办方能置顶");
  await post(runtime, eventId, postId);
  await db.update(eventPosts).set({ pinned }).where(eq(eventPosts.id, postId));
  return { pinned };
}
