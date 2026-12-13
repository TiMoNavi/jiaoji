/**
 * 活动广场：已入场的成员在活动里发帖（文字加图片）、评论、点赞，主办方可以置顶和删帖。
 * 见 docs/design/11-event-creation.md 第 7 节和决定 D50。
 *
 * 广场只有本场的成员和主办方看得到；内容不给模型读，也不进推荐。帖子和评论里不允许出现联系方式。
 */
import { z } from "zod";
import { IsoDateTime, Uuid } from "./common";
import { EventRole } from "./event";

export const POST_BODY_MAX = 2000;
export const COMMENT_BODY_MAX = 500;
export const POST_IMAGES_MAX = 4;
/** 单张图片上限（字节）。前端会先压成 1600 像素以内的 JPEG，通常在 500 KB 以下 */
export const POST_IMAGE_BYTES = 1_500_000;

/** 发帖或评论的人。只有昵称、主页地址和身份 */
export const PlazaAuthor = z.object({
  handle: z.string().nullable(),
  display_name: z.string(),
  role: EventRole,
});
export type PlazaAuthor = z.infer<typeof PlazaAuthor>;

/** post 是普通帖子；announcement 是主办方的公告（只有主办方能发，带“公告”标记，列表可以单独筛） */
export const POST_KINDS = ["post", "announcement"] as const;
export const PostKind = z.enum(POST_KINDS);
export type PostKind = z.infer<typeof PostKind>;

/** POST /events/{id}/images 的返回：图片先上传，再在发帖时按 id 带上 */
export const UploadedImage = z.object({
  id: Uuid,
  width: z.int().min(1).max(8192),
  height: z.int().min(1).max(8192),
});
export type UploadedImage = z.infer<typeof UploadedImage>;

export const PostImage = UploadedImage;
export type PostImage = z.infer<typeof PostImage>;

/** POST /events/{id}/posts。正文和图片至少要有一样 */
export const CreatePost = z
  .object({
    kind: PostKind.default("post"),
    body: z.string().trim().max(POST_BODY_MAX).default(""),
    image_ids: z.array(Uuid).max(POST_IMAGES_MAX).default([]),
  })
  .refine((post) => post.body.length > 0 || post.image_ids.length > 0, {
    message: "写点什么，或者放一张图",
  });
export type CreatePost = z.infer<typeof CreatePost>;

/**
 * PATCH /events/{id}/posts/{postId}：只有作者能改。image_ids 是改完后的完整图片列表（顺序即显示顺序），
 * 里面可以有帖子原来的图，也可以有刚上传的；原来有、这次没带的图会被删掉。
 */
export const UpdatePost = z
  .object({
    body: z.string().trim().max(POST_BODY_MAX),
    image_ids: z.array(Uuid).max(POST_IMAGES_MAX),
  })
  .refine((post) => post.body.length > 0 || post.image_ids.length > 0, {
    message: "写点什么，或者放一张图",
  });
export type UpdatePost = z.infer<typeof UpdatePost>;

export const EventPost = z.object({
  id: Uuid,
  kind: PostKind,
  author: PlazaAuthor,
  body: z.string(),
  images: z.array(PostImage),
  pinned: z.boolean(),
  created_at: IsoDateTime,
  /** 改过的帖子才有 */
  edited_at: IsoDateTime.nullable(),
  comment_count: z.int().nonnegative(),
  like_count: z.int().nonnegative(),
  /** 我是不是已经点过赞 */
  liked: z.boolean(),
  /** 只有作者能改 */
  can_edit: z.boolean(),
  /** 本人和主办方可以删 */
  can_delete: z.boolean(),
  /** 只有主办方能置顶 */
  can_pin: z.boolean(),
});
export type EventPost = z.infer<typeof EventPost>;

/** GET /events/{id}/posts 的筛选：kind 只看公告或普通帖，mine 只看我发的 */
export const PostFilter = z.object({
  kind: PostKind.optional(),
  mine: z.boolean().optional(),
});
export type PostFilter = z.infer<typeof PostFilter>;

/** GET /events/{id}/posts：置顶的排最前，其余按时间倒序；next_cursor 为空表示到底了 */
export const PostPage = z.object({
  items: z.array(EventPost),
  next_cursor: z.string().nullable(),
});
export type PostPage = z.infer<typeof PostPage>;

export const CreateComment = z.object({
  body: z.string().trim().min(1, "写点什么").max(COMMENT_BODY_MAX),
});
export type CreateComment = z.infer<typeof CreateComment>;

export const PostComment = z.object({
  id: Uuid,
  author: PlazaAuthor,
  body: z.string(),
  created_at: IsoDateTime,
  can_delete: z.boolean(),
});
export type PostComment = z.infer<typeof PostComment>;

export const PostComments = z.object({ items: z.array(PostComment) });
export type PostComments = z.infer<typeof PostComments>;

/** POST /events/{id}/posts/{postId}/like：点赞和取消是同一个开关 */
export const PostLike = z.object({ liked: z.boolean(), like_count: z.int().nonnegative() });
export type PostLike = z.infer<typeof PostLike>;

export const PostPin = z.object({ pinned: z.boolean() });
export type PostPin = z.infer<typeof PostPin>;

/** GET /events/{id}/photos：相册，把广场里的图片按时间倒序排在一起 */
export const EventPhotos = z.object({
  items: z.array(PostImage.extend({ post_id: Uuid, created_at: IsoDateTime })),
});
export type EventPhotos = z.infer<typeof EventPhotos>;
