import type { InternalApi, PROFILE_INTERNAL } from "@jiaoji/schema";
/**
 * 活动模块的路由。接口说明见 ./README.md。
 */
import { type Conversations } from "@jiaoji/server";
import type { Db } from "@jiaoji/db";

import {
  ActivityAction,
  CreateActivity,
  CreateComment,
  CreatePost,
  EventEdit,
  MemberAction,
  POST_IMAGE_BYTES,
  PostKind,
  PostPin,
  UpdateActivity,
  UpdatePost,
  Uuid,
  EventDuties,
} from "@jiaoji/schema";

import { memoryRateLimiter, type RateLimiter } from "@jiaoji/service-kit";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { AppError } from "@jiaoji/server";
import type { ApiModule } from "@jiaoji/server";
import { createActivityService } from "./activity/service";
import { createActivityTools } from "./activity/tools";
import type { EventDrafter } from "./draft";
import type { ObjectStore } from "@jiaoji/server";
import { type CardReader } from "@jiaoji/server";
import { createPlazaService, imageType } from "./plaza";
import { createEventRead, createEventService } from "./service";
import { createEventTools } from "./tools";

export { createEventRead, createEventService, createEventTools };
export { createDrafterFromEnv, createModelDrafter } from "./draft";

export type EventAuthentication = (request: Request) => Promise<string | null>;

const memberInput = z.object({ action: MemberAction });
const draftInput = z.object({ idea: z.string().trim().min(2).max(500) });
/** 每人每 10 分钟最多让 AI 起草几次 */
export const DRAFT_RULE = { limit: 10, windowMs: 10 * 60 * 1000 };

export function createEventModule(
  db: Db,
  authenticate: EventAuthentication,
  /** 写接口只接受来自本站页面的请求 */
  origin: string,
  {
    clock = () => new Date(),
    drafter,
    objects,
    conversations,
    publications,
    cards,
    drafts = memoryRateLimiter(DRAFT_RULE),
  }: {
    clock?: () => Date;
    drafter?: EventDrafter;
    objects?: ObjectStore;
    conversations: Conversations;
    publications: Pick<InternalApi<typeof PROFILE_INTERNAL>, "publishedUserIds">;
    cards: CardReader;
    /** 起草限频；多实例部署要传 Redis 版 */
    drafts?: RateLimiter;
  },
) {
  const service = createEventService(db, clock, objects, conversations, publications, cards);
  const plaza = createPlazaService(db, { clock, objects, cards });
  const activity = createActivityService(db, clock, cards);
  async function countDraft(userId: string) {
    if (!(await drafts.take(userId, clock().getTime()))) {
      throw new AppError("rate_limited", "起草得太频繁了，过一会儿再试");
    }
  }

  async function signedIn(c: Context) {
    const userId = await authenticate(c.req.raw);
    if (!userId) throw new AppError("unauthorized", "请先登录");
    return userId;
  }

  function requestOrigin(c: Context) {
    const requestUrl = new URL(c.req.url);
    const forwardedProto = c.req.header("X-Forwarded-Proto")?.split(",")[0]?.trim();
    const forwardedHost = c.req.header("X-Forwarded-Host")?.split(",")[0]?.trim();
    const protocol =
      forwardedProto === "https" || forwardedProto === "http"
        ? forwardedProto
        : requestUrl.protocol.slice(0, -1);
    return `${protocol}://${forwardedHost || requestUrl.host}`;
  }

  async function writer(c: Context) {
    const requestOriginHeader = c.req.header("Origin");
    if (requestOriginHeader !== origin && requestOriginHeader !== requestOrigin(c)) {
      throw new AppError("forbidden", "请从本站页面提交");
    }
    return signedIn(c);
  }

  function parse<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
    const result = schema.safeParse(value);
    if (!result.success) {
      throw new AppError("validation_failed", "请检查填写的内容", result.error.issues);
    }
    return result.data;
  }

  async function body<T extends z.ZodType>(c: Context, schema: T) {
    const value: unknown = await c.req.json().catch(() => {
      throw new AppError("bad_request", "请求体必须是 JSON");
    });
    return parse(schema, value);
  }

  function eventId(c: Context) {
    const result = Uuid.safeParse(c.req.param("id"));
    if (!result.success) throw new AppError("not_found", "活动不存在");
    return result.data;
  }

  /** 路径里的帖子、评论、图片 id */
  function pathId(c: Context, name: string) {
    const result = Uuid.safeParse(c.req.param(name));
    if (!result.success) throw new AppError("not_found", "内容不存在");
    return result.data;
  }

  const register: ApiModule = (api: Hono) => {
    const limit = bodyLimit({
      maxSize: 64 * 1024,
      onError: () => {
        throw new AppError("payload_too_large", "内容太长了");
      },
    });
    // 一份完整的日程比别的请求大
    const activityLimit = bodyLimit({
      maxSize: 256 * 1024,
      onError: () => {
        throw new AppError("payload_too_large", "内容太长了");
      },
    });
    // 上传图片的接口放宽体积，其余都是小的 JSON
    const imageLimit = bodyLimit({
      maxSize: POST_IMAGE_BYTES + 1024,
      onError: () => {
        throw new AppError("payload_too_large", "图片太大了，请换一张小一点的");
      },
    });
    for (const path of ["/events", "/events/*", "/invites/*"]) {
      api.use(path, (c, next) =>
        c.req.method === "POST" && /\/events\/[^/]+\/(?:images|poster)$/.test(c.req.path)
          ? imageLimit(c, next)
          : /\/events\/[^/]+\/activities(\/|$)/.test(c.req.path)
            ? activityLimit(c, next)
            : limit(c, next),
      );
      api.use(path, async (c, next) => {
        c.header("Cache-Control", "no-store");
        await next();
      });
    }

    api.get("/events", async (c) => c.json(await service.mine(await signedIn(c))));
    api.post("/events", async (c) => {
      const userId = await writer(c);
      return c.json(await service.create(userId, await body(c, EventEdit)), 201);
    });
    // 只返回建议内容，不写数据库；主办方改过、保存了才算数
    api.post("/events/ai-draft", async (c) => {
      const userId = await writer(c);
      const { idea } = await body(c, draftInput);
      if (!drafter) throw new AppError("unavailable", "AI 起草还没有开通，直接填表就行");
      await countDraft(userId);
      return c.json(await drafter(idea));
    });
    // 对话里正在起草的活动，给右栏预览用。路径里的不是活动编号，要排在 :id 之前
    api.get("/events/by-conversation/:conversationId", async (c) => {
      const userId = await signedIn(c);
      const id = Uuid.safeParse(c.req.param("conversationId"));
      if (!id.success) throw new AppError("not_found", "对话不存在");
      const conversation = await conversations.find(userId, id.data, "event");
      if (!conversation?.eventId) throw new AppError("not_found", "这场对话还没有开始起草活动");
      return c.json(await service.chat(userId, conversation.eventId, id.data));
    });
    api.post("/events/:id/conversation", async (c) =>
      c.json(await service.openChat(await writer(c), eventId(c))),
    );
    api.post("/events/:id/conversation/:conversationId/review", async (c) => {
      const userId = await writer(c);
      const decision = await body(c, z.object({ id: Uuid, apply: z.boolean() }));
      return c.json(await service.chat(userId, eventId(c), pathId(c, "conversationId"), decision));
    });
    api.post("/events/:id/poster", async (c) => {
      const userId = await writer(c);
      const bytes = new Uint8Array(await c.req.arrayBuffer());
      if (bytes.length > POST_IMAGE_BYTES)
        throw new AppError("payload_too_large", "图片太大了，请换一张小一点的");
      const contentType = imageType(bytes);
      if (!contentType) throw new AppError("validation_failed", "请选择 JPEG、PNG 或 WebP 图片");
      return c.json(await service.replacePoster(userId, eventId(c), { bytes, contentType }));
    });
    api.delete("/events/:id/poster", async (c) =>
      c.json(await service.replacePoster(await writer(c), eventId(c))),
    );
    async function poster(c: Context, source: Parameters<typeof service.poster>[1]) {
      const image = await service.poster(pathId(c, "posterId"), source);
      return c.body(Buffer.from(image.bytes), 200, {
        "Content-Type": image.contentType,
        "X-Content-Type-Options": "nosniff",
      });
    }
    api.get("/invites/:code/poster/:posterId", (c) => poster(c, { code: c.req.param("code") }));
    api.get("/events/:id/poster/:posterId", async (c) => {
      return poster(c, { eventId: eventId(c), userId: await signedIn(c) });
    });
    api.get("/events/:id", async (c) => c.json(await service.get(await signedIn(c), eventId(c))));
    api.patch("/events/:id", async (c) => {
      const userId = await writer(c);
      return c.json(await service.update(userId, eventId(c), await body(c, EventEdit)));
    });
    api.post("/events/:id/duplicate", async (c) => {
      const userId = await writer(c);
      return c.json(await service.duplicate(userId, eventId(c)), 201);
    });
    api.post("/events/:id/end", async (c) => {
      const userId = await writer(c);
      return c.json(await service.endNow(userId, eventId(c)));
    });
    api.delete("/events/:id", async (c) => {
      const userId = await writer(c);
      await service.remove(userId, eventId(c));
      return c.body(null, 204);
    });
    api.post("/events/:id/publish", async (c) =>
      c.json(await service.publish(await writer(c), eventId(c))),
    );
    api.post("/events/:id/code", async (c) =>
      c.json(await service.resetCode(await writer(c), eventId(c))),
    );
    api.post("/events/:id/leave", async (c) => {
      await service.leave(await writer(c), eventId(c));
      return c.body(null, 204);
    });
    api.get("/events/:id/members", async (c) =>
      c.json({ items: await service.members(await signedIn(c), eventId(c)) }),
    );
    api.patch("/events/:id/members/:userId", async (c) => {
      const userId = await writer(c);
      const target = parse(Uuid, c.req.param("userId"));
      const { action } = await body(c, memberInput);
      await service.setMember(userId, eventId(c), target, action);
      return c.body(null, 204);
    });
    api.put("/events/:id/members/:userId/duties", async (c) => {
      const userId = await writer(c);
      const target = parse(Uuid, c.req.param("userId"));
      const { duties } = await body(c, EventDuties);
      await service.setDuties(userId, eventId(c), target, duties);
      return c.body(null, 204);
    });
    // 含面向人群，只给主办方看；画像和推荐模块在服务端直接用 EventRead
    api.get("/events/:id/context", async (c) => {
      const id = eventId(c);
      await service.get(await signedIn(c), id);
      const context = await service.context(id);
      if (!context) throw new AppError("not_found", "活动还没有发布");
      return c.json(context);
    });

    api.get("/invites/:code", async (c) =>
      c.json(await service.publicByCode(c.req.param("code"), await authenticate(c.req.raw))),
    );
    api.get("/invites/:code/people", async (c) =>
      c.json(await service.people(c.req.param("code"), await authenticate(c.req.raw))),
    );
    api.post("/invites/:code/join", async (c) =>
      c.json(await service.join(await writer(c), c.req.param("code"))),
    );

    // ---- 功能模块：日程、签到……（只有本场成员和主办方）----
    api.get("/events/:id/activities", async (c) =>
      c.json(await activity.list(await signedIn(c), eventId(c))),
    );
    api.post("/events/:id/activities", async (c) => {
      const userId = await writer(c);
      return c.json(await activity.create(userId, eventId(c), await body(c, CreateActivity)), 201);
    });
    api.patch("/events/:id/activities/:activityId", async (c) => {
      const userId = await writer(c);
      const input = await body(c, UpdateActivity);
      return c.json(await activity.update(userId, eventId(c), pathId(c, "activityId"), input));
    });
    api.delete("/events/:id/activities/:activityId", async (c) => {
      await activity.remove(await writer(c), eventId(c), pathId(c, "activityId"));
      return c.body(null, 204);
    });
    api.post("/events/:id/activities/:activityId/actions", async (c) => {
      const userId = await writer(c);
      const input = await body(c, ActivityAction);
      return c.json(await activity.act(userId, eventId(c), pathId(c, "activityId"), input));
    });
    api.get("/events/:id/activities/:activityId/:query", async (c) => {
      const userId = await signedIn(c);
      const id = pathId(c, "activityId");
      return c.json(await activity.query(userId, eventId(c), id, c.req.param("query")));
    });

    // ---- 广场：帖子、评论、点赞、图片、相册（只有本场成员和主办方）----
    api.get("/events/:id/posts", async (c) => {
      const kind = PostKind.safeParse(c.req.query("kind"));
      const filter = {
        kind: kind.success ? kind.data : undefined,
        mine: c.req.query("mine") === "1",
      };
      return c.json(
        await plaza.posts(eventId(c), await signedIn(c), c.req.query("cursor"), filter),
      );
    });
    api.get("/events/:id/posts/:postId", async (c) =>
      c.json(await plaza.getPost(eventId(c), await signedIn(c), pathId(c, "postId"))),
    );
    api.patch("/events/:id/posts/:postId", async (c) => {
      const userId = await writer(c);
      const input = await body(c, UpdatePost);
      return c.json(await plaza.updatePost(eventId(c), userId, pathId(c, "postId"), input));
    });
    api.post("/events/:id/posts", async (c) => {
      const userId = await writer(c);
      return c.json(await plaza.createPost(eventId(c), userId, await body(c, CreatePost)), 201);
    });
    api.delete("/events/:id/posts/:postId", async (c) => {
      await plaza.deletePost(eventId(c), await writer(c), pathId(c, "postId"));
      return c.body(null, 204);
    });
    api.put("/events/:id/posts/:postId/pin", async (c) => {
      const userId = await writer(c);
      const { pinned } = await body(c, PostPin);
      return c.json(await plaza.pin(eventId(c), userId, pathId(c, "postId"), pinned));
    });
    api.post("/events/:id/posts/:postId/like", async (c) =>
      c.json(await plaza.like(eventId(c), await writer(c), pathId(c, "postId"))),
    );
    api.get("/events/:id/posts/:postId/comments", async (c) =>
      c.json(await plaza.comments(eventId(c), await signedIn(c), pathId(c, "postId"))),
    );
    api.post("/events/:id/posts/:postId/comments", async (c) => {
      const userId = await writer(c);
      const input = await body(c, CreateComment);
      return c.json(await plaza.addComment(eventId(c), userId, pathId(c, "postId"), input), 201);
    });
    api.delete("/events/:id/posts/:postId/comments/:commentId", async (c) => {
      await plaza.deleteComment(
        eventId(c),
        await writer(c),
        pathId(c, "postId"),
        pathId(c, "commentId"),
      );
      return c.body(null, 204);
    });
    api.post("/events/:id/images", async (c) => {
      const userId = await writer(c);
      const bytes = new Uint8Array(await c.req.arrayBuffer());
      const size = { width: Number(c.req.query("w")), height: Number(c.req.query("h")) };
      return c.json(await plaza.uploadImage(eventId(c), userId, bytes, size), 201);
    });
    api.get("/events/:id/images/:imageId", async (c) => {
      const image = await plaza.image(eventId(c), await signedIn(c), pathId(c, "imageId"));
      // 图片 id 不会变，但只有本场的人能看：浏览器可以缓存，中间的缓存不行
      return c.body(Buffer.from(image.bytes), 200, {
        "Content-Type": image.contentType,
        "Cache-Control": "private, max-age=86400",
        "X-Content-Type-Options": "nosniff",
      });
    });
    api.get("/events/:id/photos", async (c) =>
      c.json(await plaza.photos(eventId(c), await signedIn(c))),
    );
  };

  return {
    register,
    service,
    plaza,
    read: createEventRead(db, service),
    tools: [
      ...createEventTools(db, service, clock, conversations),
      ...createActivityTools(service, activity, clock),
    ],
  };
}
