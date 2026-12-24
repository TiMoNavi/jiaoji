/**
 * 活动广场的领域服务（决定 D50、D51）：帖子、图片、评论、点赞。
 *
 * - 只有本场已入场的成员和主办方能读、能写；退出或被移出的人立即看不到。
 * - 主办方可以在活动设置里关掉广场或相册，或者设成只有主办方能发帖（成员仍可评论和点赞）。
 * - 帖子和评论里不允许联系方式（和活动页其他地方一致）。
 * - 内容不进模型、不进推荐，也不发领域事件。
 * - 图片放对象存储，库里只存 key；先上传后发帖，没挂上帖子的图片过一小时清掉。
 */
import { type CardReader } from "@jiaoji/server";
import { randomUUID } from "node:crypto";
import {
  eventMembers,
  eventPostComments,
  eventPostImages,
  eventPostLikes,
  eventPosts,
  events,
} from "./db";
import type { Db } from "@jiaoji/db";
import { canInEvent } from "@jiaoji/policy";
import {
  COMMENT_BODY_MAX,
  POST_IMAGE_BYTES,
  POST_IMAGES_MAX,
  resolveEventSettings,
} from "@jiaoji/schema";
import type {
  CreateComment,
  CreatePost,
  EventPhotos,
  EventPost,
  EventRole,
  PlazaAuthor,
  PostComment,
  PostComments,
  PostFilter,
  PostKind,
  PostLike,
  PostPage,
  UpdatePost,
  UploadedImage,
} from "@jiaoji/schema";
import { and, asc, desc, eq, gt, inArray, isNull, lt, sql } from "drizzle-orm";
import { redactContacts } from "@jiaoji/server";
import { AppError } from "@jiaoji/server";
import type { ObjectStore } from "@jiaoji/server";

const PAGE_SIZE = 20;
/** 每人每小时最多发几条帖子、几条评论 */
const POST_LIMIT = 20;
const COMMENT_LIMIT = 60;
/** 每人同时最多有几张还没发出去的图 */
const PENDING_IMAGES = 12;
const HOUR = 60 * 60 * 1000;
const PHOTO_LIMIT = 120;

const EXTENSION = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as const;

/** 图片的前几个字节：JPEG、PNG、WebP */
export function imageType(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)
    return "image/png";
  const riff = String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF";
  if (riff && String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP") return "image/webp";
  return null;
}

const PLACEHOLDER = /\[(?:CONTACT_[A-Z_]+\d*|手机号\d*|邮箱\d*|微信号\d*)\]/;

function noContacts(text: string) {
  if (redactContacts(text).text !== text || PLACEHOLDER.test(text)) {
    throw new AppError(
      "validation_failed",
      "广场里不要写手机号、邮箱、微信号。联系方式请放在个人主页的“联系方式”里，由你决定给谁看",
    );
  }
}

type PostRow = typeof eventPosts.$inferSelect;

export function createPlazaService(
  db: Db,
  {
    clock = () => new Date(),
    objects,
    cards: cardsOf,
  }: { clock?: () => Date; objects?: ObjectStore; cards: CardReader },
) {
  /** 能进广场的人：已入场的成员和主办方。返回他是不是主办方，以及这场活动的板块设置 */
  async function access(eventId: string, userId: string, section: "plaza" | "album" = "plaza") {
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
    const [member] = await db
      .select({
        role: eventMembers.role,
        duties: eventMembers.duties,
        state: eventMembers.state,
      })
      .from(eventMembers)
      .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.userId, userId)));
    const organizer =
      member?.role === "organizer" || (member?.state === "active" && canInEvent(member, "manage"));
    if (!organizer && member?.state !== "active") {
      throw new AppError("forbidden", "报名入场后才能看广场");
    }
    return { organizer, settings };
  }

  /** 一批人的昵称、主页地址和在本场的身份 */
  async function authorsOf(eventId: string, ids: string[]) {
    const map = new Map<string, PlazaAuthor>();
    if (!ids.length) return map;
    const cards = await cardsOf(ids);
    const roles = await db
      .select({ userId: eventMembers.userId, role: eventMembers.role })
      .from(eventMembers)
      .where(and(eq(eventMembers.eventId, eventId), inArray(eventMembers.userId, ids)));
    const roleOf = new Map(roles.map((row) => [row.userId, row.role]));
    for (const card of cards.values()) {
      map.set(card.id, {
        handle: card.handle,
        display_name: card.displayName,
        role: (roleOf.get(card.id) ?? "member") as EventRole,
      });
    }
    return map;
  }
  const unknownAuthor: PlazaAuthor = { handle: null, display_name: "已离开的人", role: "member" };

  async function post(eventId: string, postId: string) {
    const [row] = await db
      .select()
      .from(eventPosts)
      .where(and(eq(eventPosts.id, postId), eq(eventPosts.eventId, eventId)));
    if (!row) throw new AppError("not_found", "这条帖子不存在，或已被删除");
    return row;
  }

  /** 删对象是尽力而为：删不掉只留一个没人引用的孤儿对象，不能因此让用户的操作失败 */
  async function removeObjects(keys: string[]) {
    if (!objects || !keys.length) return;
    await objects.delete(keys).catch((error) => console.warn("广场图片对象没删掉", error));
  }

  async function present(
    eventId: string,
    viewerId: string,
    organizer: boolean,
    rows: PostRow[],
  ): Promise<EventPost[]> {
    if (!rows.length) return [];
    const ids = rows.map((row) => row.id);
    const authors = await authorsOf(eventId, [...new Set(rows.map((row) => row.authorId))]);
    const images = await db
      .select({
        id: eventPostImages.id,
        postId: eventPostImages.postId,
        width: eventPostImages.width,
        height: eventPostImages.height,
      })
      .from(eventPostImages)
      .where(inArray(eventPostImages.postId, ids))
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
    return rows.map((row) => ({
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
      can_edit: row.authorId === viewerId,
      can_delete: organizer || row.authorId === viewerId,
      can_pin: organizer,
    }));
  }

  async function recentCount(table: "post" | "comment", userId: string) {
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

  return {
    async posts(
      eventId: string,
      userId: string,
      cursor?: string,
      filter: PostFilter = {},
    ): Promise<PostPage> {
      const { organizer } = await access(eventId, userId);
      const offset = Math.max(0, Number.parseInt(cursor ?? "0", 10) || 0);
      const rows = await db
        .select()
        .from(eventPosts)
        .where(
          and(
            eq(eventPosts.eventId, eventId),
            filter.kind ? eq(eventPosts.kind, filter.kind) : undefined,
            filter.mine ? eq(eventPosts.authorId, userId) : undefined,
          ),
        )
        .orderBy(desc(eventPosts.pinned), desc(eventPosts.createdAt), desc(eventPosts.id))
        .limit(PAGE_SIZE + 1)
        .offset(offset);
      const page = rows.slice(0, PAGE_SIZE);
      return {
        items: await present(eventId, userId, organizer, page),
        next_cursor: rows.length > PAGE_SIZE ? String(offset + PAGE_SIZE) : null,
      };
    },

    async getPost(eventId: string, userId: string, postId: string): Promise<EventPost> {
      const { organizer } = await access(eventId, userId);
      const [item] = await present(eventId, userId, organizer, [await post(eventId, postId)]);
      return item!;
    },

    async createPost(eventId: string, userId: string, input: CreatePost): Promise<EventPost> {
      const { organizer, settings } = await access(eventId, userId);
      if (input.kind === "announcement" && !organizer) {
        throw new AppError("forbidden", "只有主办方能发公告");
      }
      if (!organizer && settings.plaza.posting === "organizer") {
        throw new AppError("forbidden", "这场活动只有主办方能发帖，你可以评论和点赞");
      }
      noContacts(input.body);
      if ((await recentCount("post", userId)) >= POST_LIMIT) {
        throw new AppError("rate_limited", "发得太频繁了，过一会儿再发");
      }
      const row = await db.transaction(async (tx) => {
        const ids = [...new Set(input.image_ids)];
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
      const [item] = await present(eventId, userId, organizer, [row]);
      return item!;
    },

    /** 只有作者能改（主办方只能删、不能改别人的话）。改完后的图片列表以请求里的为准 */
    async updatePost(
      eventId: string,
      userId: string,
      postId: string,
      input: UpdatePost,
    ): Promise<EventPost> {
      const { organizer } = await access(eventId, userId);
      const current = await post(eventId, postId);
      if (current.authorId !== userId) throw new AppError("forbidden", "只能改自己的帖子");
      noContacts(input.body);
      const ids = [...new Set(input.image_ids)];
      const removed = await db.transaction(async (tx) => {
        const own = await tx
          .select({ id: eventPostImages.id, key: eventPostImages.storageKey })
          .from(eventPostImages)
          .where(eq(eventPostImages.postId, postId))
          .orderBy(asc(eventPostImages.position));
        const fresh = ids.filter((id) => !own.some((image) => image.id === id));
        if (fresh.length) {
          const pending = await tx
            .select({ id: eventPostImages.id })
            .from(eventPostImages)
            .where(
              and(
                inArray(eventPostImages.id, fresh),
                eq(eventPostImages.eventId, eventId),
                eq(eventPostImages.uploaderId, userId),
                isNull(eventPostImages.postId),
              ),
            );
          if (pending.length !== fresh.length) {
            throw new AppError("validation_failed", "有图片已经失效，请重新上传");
          }
        }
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
          await tx
            .update(eventPostImages)
            .set({ postId, position })
            .where(eq(eventPostImages.id, id));
        }
        if (input.body !== current.body || imagesChanged) {
          await tx
            .update(eventPosts)
            .set({ body: input.body, editedAt: clock() })
            .where(eq(eventPosts.id, postId));
        }
        return dropped.map((image) => image.key);
      });
      await removeObjects(removed);
      const [item] = await present(eventId, userId, organizer, [await post(eventId, postId)]);
      return item!;
    },

    async deletePost(eventId: string, userId: string, postId: string) {
      const { organizer } = await access(eventId, userId);
      const row = await post(eventId, postId);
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
      await removeObjects(keys);
    },

    async pin(eventId: string, userId: string, postId: string, pinned: boolean) {
      const { organizer } = await access(eventId, userId);
      if (!organizer) throw new AppError("forbidden", "只有主办方能置顶");
      await post(eventId, postId);
      await db.update(eventPosts).set({ pinned }).where(eq(eventPosts.id, postId));
      return { pinned };
    },

    async like(eventId: string, userId: string, postId: string): Promise<PostLike> {
      await access(eventId, userId);
      await post(eventId, postId);
      const removed = await db
        .delete(eventPostLikes)
        .where(and(eq(eventPostLikes.postId, postId), eq(eventPostLikes.userId, userId)))
        .returning({ postId: eventPostLikes.postId });
      if (!removed.length) {
        await db
          .insert(eventPostLikes)
          .values({ postId, userId, createdAt: clock() })
          .onConflictDoNothing();
      }
      const [count] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(eventPostLikes)
        .where(eq(eventPostLikes.postId, postId));
      return { liked: !removed.length, like_count: count?.n ?? 0 };
    },

    async comments(eventId: string, userId: string, postId: string): Promise<PostComments> {
      const { organizer } = await access(eventId, userId);
      await post(eventId, postId);
      const rows = await db
        .select()
        .from(eventPostComments)
        .where(eq(eventPostComments.postId, postId))
        .orderBy(asc(eventPostComments.createdAt), asc(eventPostComments.id));
      const authors = await authorsOf(eventId, [...new Set(rows.map((row) => row.authorId))]);
      return {
        items: rows.map((row) => ({
          id: row.id,
          author: authors.get(row.authorId) ?? unknownAuthor,
          body: row.body,
          created_at: row.createdAt.toISOString(),
          can_delete: organizer || row.authorId === userId,
        })),
      };
    },

    async addComment(
      eventId: string,
      userId: string,
      postId: string,
      input: CreateComment,
    ): Promise<PostComment> {
      await access(eventId, userId);
      await post(eventId, postId);
      if (input.body.length > COMMENT_BODY_MAX) {
        throw new AppError("validation_failed", "评论太长了");
      }
      noContacts(input.body);
      if ((await recentCount("comment", userId)) >= COMMENT_LIMIT) {
        throw new AppError("rate_limited", "评论得太频繁了，过一会儿再试");
      }
      const [row] = await db
        .insert(eventPostComments)
        .values({ postId, authorId: userId, body: input.body, createdAt: clock() })
        .returning();
      const authors = await authorsOf(eventId, [userId]);
      return {
        id: row!.id,
        author: authors.get(userId) ?? unknownAuthor,
        body: row!.body,
        created_at: row!.createdAt.toISOString(),
        can_delete: true,
      };
    },

    async deleteComment(eventId: string, userId: string, postId: string, commentId: string) {
      const { organizer } = await access(eventId, userId);
      await post(eventId, postId);
      const [row] = await db
        .select()
        .from(eventPostComments)
        .where(and(eq(eventPostComments.id, commentId), eq(eventPostComments.postId, postId)));
      if (!row) throw new AppError("not_found", "这条评论不存在");
      if (!organizer && row.authorId !== userId) {
        throw new AppError("forbidden", "只能删自己的评论");
      }
      await db.delete(eventPostComments).where(eq(eventPostComments.id, commentId));
    },

    /** 先上传，发帖时再按 id 带上。宽高只用来给页面留位置，不参与安全判断 */
    async uploadImage(
      eventId: string,
      userId: string,
      bytes: Uint8Array,
      size: { width: number; height: number },
    ): Promise<UploadedImage> {
      const { organizer, settings } = await access(eventId, userId);
      if (!objects) throw new AppError("unavailable", "图片功能暂时没有配置存储，先发文字吧");
      if (!organizer && settings.plaza.posting === "organizer") {
        throw new AppError("forbidden", "这场活动只有主办方能发帖");
      }
      const type = imageType(bytes);
      if (!bytes.length || !type) {
        throw new AppError("validation_failed", "请选 JPG、PNG 或 WebP 图片");
      }
      if (bytes.length > POST_IMAGE_BYTES) {
        throw new AppError("payload_too_large", "图片太大了，请换一张小一点的");
      }
      const width = Math.min(Math.max(Math.round(size.width) || 1, 1), 8192);
      const height = Math.min(Math.max(Math.round(size.height) || 1, 1), 8192);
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
      await removeObjects(stale.map((image) => image.key));
      const [pending] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(eventPostImages)
        .where(and(eq(eventPostImages.uploaderId, userId), isNull(eventPostImages.postId)));
      if ((pending?.n ?? 0) >= PENDING_IMAGES) {
        throw new AppError("rate_limited", `一次最多先传 ${POST_IMAGES_MAX} 张，发出去再传`);
      }
      const id = randomUUID();
      const key = `event-plaza/${eventId}/${id}.${EXTENSION[type]}`;
      await objects.put(key, bytes, type);
      try {
        await db.insert(eventPostImages).values({
          id,
          eventId,
          uploaderId: userId,
          contentType: type,
          storageKey: key,
          width,
          height,
          createdAt: clock(),
        });
      } catch (error) {
        await removeObjects([key]);
        throw error;
      }
      return { id, width, height };
    },

    /** 读一张图：本场的人可以看已经发出去的图，传图的人还能看自己没发的 */
    async image(eventId: string, userId: string, imageId: string) {
      await access(eventId, userId);
      const [row] = await db
        .select()
        .from(eventPostImages)
        .where(and(eq(eventPostImages.id, imageId), eq(eventPostImages.eventId, eventId)));
      if (!row || (!row.postId && row.uploaderId !== userId)) {
        throw new AppError("not_found", "图片不存在");
      }
      const stored = await objects?.get(row.storageKey);
      if (!stored) throw new AppError("not_found", "图片不存在");
      return { contentType: row.contentType, bytes: stored.bytes };
    },

    async photos(eventId: string, userId: string): Promise<EventPhotos> {
      await access(eventId, userId, "album");
      const rows = await db
        .select({
          id: eventPostImages.id,
          postId: eventPostImages.postId,
          width: eventPostImages.width,
          height: eventPostImages.height,
          createdAt: eventPostImages.createdAt,
        })
        .from(eventPostImages)
        .where(
          and(eq(eventPostImages.eventId, eventId), sql`${eventPostImages.postId} is not null`),
        )
        .orderBy(desc(eventPostImages.createdAt))
        .limit(PHOTO_LIMIT);
      return {
        items: rows.map((row) => ({
          id: row.id,
          post_id: row.postId!,
          width: row.width,
          height: row.height,
          created_at: row.createdAt.toISOString(),
        })),
      };
    },
  };
}

export type PlazaService = ReturnType<typeof createPlazaService>;
