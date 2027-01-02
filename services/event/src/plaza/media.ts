import { AppError, imageType } from "@jiaoji/server";
import {
  POST_IMAGES_MAX,
  POST_IMAGE_BYTES,
  type EventPhotos,
  type UploadedImage,
} from "@jiaoji/schema";
import type { PlazaRuntime } from "./runtime";
import { eventPostImages, eventPosts } from "../db";
import { and, desc, eq, isNull, isNotNull, lt, or, sql } from "drizzle-orm";
import { HOUR, PENDING_IMAGES, PHOTO_LIMIT } from "./limits";
import { access, requirePublishing } from "./access";
import { randomUUID } from "node:crypto";

function checkImage(bytes: Uint8Array, size: { width: number; height: number }) {
  const type = imageType(bytes);
  if (!bytes.length || !type) {
    throw new AppError("validation_failed", "请选 JPG、PNG 或 WebP 图片");
  }
  if (bytes.length > POST_IMAGE_BYTES) {
    throw new AppError("payload_too_large", "图片太大了，请换一张小一点的");
  }
  const width = Math.min(Math.max(Math.round(size.width) || 1, 1), 8192);
  const height = Math.min(Math.max(Math.round(size.height) || 1, 1), 8192);
  return { type, width, height } as const;
}

async function checkPendingQuota(runtime: PlazaRuntime, userId: string) {
  const { db, clock } = runtime;

  // 清掉自己传了一小时还没发出去的图（行和对象都删），再看还剩几张
  const stale = await db
    .delete(eventPostImages)
    .where(
      and(
        eq(eventPostImages.uploaderId, userId),
        isNull(eventPostImages.postId),
        lt(eventPostImages.createdAt, new Date(clock().getTime() - HOUR)),
      ),
    )
    .returning({ key: eventPostImages.storageKey });
  await removeObjects(
    runtime,
    stale.map((image) => image.key),
  );
  const [pending] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(eventPostImages)
    .where(and(eq(eventPostImages.uploaderId, userId), isNull(eventPostImages.postId)));
  if ((pending?.n ?? 0) >= PENDING_IMAGES) {
    throw new AppError("rate_limited", `一次最多先传 ${POST_IMAGES_MAX} 张，发出去再传`);
  }
}

/** 删对象是尽力而为：删不掉只留一个没人引用的孤儿对象，不能因此让用户的操作失败 */
export async function removeObjects(runtime: PlazaRuntime, keys: string[]) {
  const { objects } = runtime;

  if (!objects || !keys.length) return;
  await objects.delete(keys).catch((error) => console.warn("广场图片对象没删掉", error));
}

/** 先上传，发帖时再按 id 带上。宽高只用来给页面留位置，不参与安全判断 */
export async function uploadImage(
  runtime: PlazaRuntime,
  eventId: string,
  userId: string,
  bytes: Uint8Array,
  size: { width: number; height: number },
): Promise<UploadedImage> {
  const { objects, db, clock } = runtime;

  const rights = await access(runtime, eventId, userId);
  requirePublishing(rights, "post");
  if (!objects) throw new AppError("unavailable", "图片功能暂时没有配置存储，先发文字吧");

  const { type, width, height } = checkImage(bytes, size);
  await checkPendingQuota(runtime, userId);
  const id = randomUUID();
  const key = `event-plaza/${eventId}/${id}.${EXTENSION[type]}`;
  await objects.put(key, bytes, type);
  try {
    await db.transaction(async (tx) => {
      const current = await access(runtime, eventId, userId, "posts", tx);
      requirePublishing(current, "post");
      await tx.insert(eventPostImages).values({
        id,
        instanceId: current.instanceId,
        eventId,
        uploaderId: userId,
        contentType: type,
        storageKey: key,
        width,
        height,
        createdAt: clock(),
      });
    });
  } catch (error) {
    await removeObjects(runtime, [key]);
    throw error;
  }
  return { id, width, height };
}

const published = and(
  eq(eventPosts.id, eventPostImages.postId),
  eq(eventPosts.eventId, eventPostImages.eventId),
  eq(eventPosts.instanceId, eventPostImages.instanceId),
  isNull(eventPosts.hiddenAt),
);

async function imageRecord(
  runtime: PlazaRuntime,
  eventId: string,
  userId: string,
  imageId: string,
  instanceId: string,
) {
  const [row] = await runtime.db
    .select({
      storageKey: eventPostImages.storageKey,
      contentType: eventPostImages.contentType,
    })
    .from(eventPostImages)
    .leftJoin(eventPosts, published)
    .where(
      and(
        eq(eventPostImages.id, imageId),
        eq(eventPostImages.instanceId, instanceId),
        eq(eventPostImages.eventId, eventId),
        or(
          isNotNull(eventPosts.id),
          runtime.viaAlbum
            ? undefined
            : and(isNull(eventPostImages.postId), eq(eventPostImages.uploaderId, userId)),
        ),
      ),
    );
  if (!row) throw new AppError("not_found", "图片不存在");
  return row;
}

/** 读一张图：本场的人可以看已经发出去的图，传图的人还能看自己没发的 */
export async function image(
  runtime: PlazaRuntime,
  eventId: string,
  userId: string,
  imageId: string,
) {
  const section = runtime.viaAlbum ? "photos" : "posts";
  const { instanceId } = await access(runtime, eventId, userId, section);
  const row = await imageRecord(runtime, eventId, userId, imageId, instanceId);
  const stored = await runtime.objects?.get(row.storageKey);
  if (!stored) throw new AppError("not_found", "图片不存在");
  // 在取对象期间可能撤帖、删图或移出成员。发送前重新确认资格和图片关联。
  const latest = await access(runtime, eventId, userId, section);
  if (latest.instanceId !== instanceId) throw new AppError("not_found", "图片不存在");
  await imageRecord(runtime, eventId, userId, imageId, instanceId);
  return { contentType: row.contentType, bytes: stored.bytes };
}

export async function photos(
  runtime: PlazaRuntime,
  eventId: string,
  userId: string,
): Promise<EventPhotos> {
  const { db } = runtime;

  const { instanceId } = await access(runtime, eventId, userId, "photos");
  const rows = await db
    .select({
      id: eventPostImages.id,
      postId: eventPostImages.postId,
      width: eventPostImages.width,
      height: eventPostImages.height,
      createdAt: eventPostImages.createdAt,
    })
    .from(eventPostImages)
    .innerJoin(eventPosts, published)
    .where(and(eq(eventPostImages.eventId, eventId), eq(eventPostImages.instanceId, instanceId)))
    .orderBy(desc(eventPostImages.createdAt))
    .limit(PHOTO_LIMIT);
  const latest = await access(runtime, eventId, userId, "photos");
  if (latest.instanceId !== instanceId)
    throw new AppError("not_found", "相册来源已改变，请重新打开");
  return {
    items: rows.map((row) => ({
      id: row.id,
      post_id: row.postId!,
      width: row.width,
      height: row.height,
      created_at: row.createdAt.toISOString(),
    })),
  };
}

const EXTENSION = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as const;
