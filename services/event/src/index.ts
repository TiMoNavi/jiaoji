import type { InternalApi, PROFILE_INTERNAL } from "@jiaoji/schema";
/**
 * 活动模块的路由。接口说明见 ./README.md。
 */
import { type Conversations, httpGuards, jsonBody, uuidParam } from "@jiaoji/server";
import type { Db } from "@jiaoji/db";

import {
  CreateComment,
  CreatePost,
  EventEdit,
  MemberAction,
  POST_IMAGE_BYTES,
  PostKind,
  PostPin,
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
  async function countDraft(userId: string) {
    if (!(await drafts.take(userId, clock().getTime()))) {
      throw new AppError("rate_limited", "起草得太频繁了，过一会儿再试");
    }
  }

  function parse<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
    const result = schema.safeParse(value);
    if (!result.success) {
      throw new AppError("validation_failed", "请检查填写的内容", result.error.issues);
    }
    return result.data;
  }

  // 邀请页可能经局域网地址或备用域名打开
  const { signedIn, writer } = httpGuards(authenticate, origin, { sameHost: true });

  const register: ApiModule = (api: Hono) => {
    const limit = bodyLimit({
      maxSize: 64 * 1024,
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
          : // 活动板块归 activity 服务，它有自己的大小限制
            /\/events\/[^/]+\/activities(\/|$)/.test(c.req.path)
            ? next()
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
      return c.json(await service.create(userId, await jsonBody(c, EventEdit)), 201);
    });
    // 只返回建议内容，不写数据库；主办方改过、保存了才算数
    api.post("/events/ai-draft", async (c) => {
      const userId = await writer(c);
      const { idea } = await jsonBody(c, draftInput);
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
      c.json(await service.openChat(await writer(c), uuidParam(c, "id", "活动不存在"))),
    );
    api.post("/events/:id/conversation/:conversationId/review", async (c) => {
      const userId = await writer(c);
      const decision = await jsonBody(c, z.object({ id: Uuid, apply: z.boolean() }));
      return c.json(
        await service.chat(
          userId,
          uuidParam(c, "id", "活动不存在"),
          uuidParam(c, "conversationId"),
          decision,
        ),
      );
    });
    api.post("/events/:id/poster", async (c) => {
      const userId = await writer(c);
      const bytes = new Uint8Array(await c.req.arrayBuffer());
      if (bytes.length > POST_IMAGE_BYTES)
        throw new AppError("payload_too_large", "图片太大了，请换一张小一点的");
      const contentType = imageType(bytes);
      if (!contentType) throw new AppError("validation_failed", "请选择 JPEG、PNG 或 WebP 图片");
      return c.json(
        await service.replacePoster(userId, uuidParam(c, "id", "活动不存在"), {
          bytes,
          contentType,
        }),
      );
    });
    api.delete("/events/:id/poster", async (c) =>
      c.json(await service.replacePoster(await writer(c), uuidParam(c, "id", "活动不存在"))),
    );
    async function poster(c: Context, source: Parameters<typeof service.poster>[1]) {
      const image = await service.poster(uuidParam(c, "posterId"), source);
      return c.body(Buffer.from(image.bytes), 200, {
        "Content-Type": image.contentType,
        "X-Content-Type-Options": "nosniff",
      });
    }
    api.get("/invites/:code/poster/:posterId", (c) => poster(c, { code: c.req.param("code") }));
    api.get("/events/:id/poster/:posterId", async (c) => {
      return poster(c, { eventId: uuidParam(c, "id", "活动不存在"), userId: await signedIn(c) });
    });
    api.get("/events/:id", async (c) =>
      c.json(await service.get(await signedIn(c), uuidParam(c, "id", "活动不存在"))),
    );
    api.patch("/events/:id", async (c) => {
      const userId = await writer(c);
      return c.json(
        await service.update(
          userId,
          uuidParam(c, "id", "活动不存在"),
          await jsonBody(c, EventEdit),
        ),
      );
    });
    api.post("/events/:id/duplicate", async (c) => {
      const userId = await writer(c);
      return c.json(await service.duplicate(userId, uuidParam(c, "id", "活动不存在")), 201);
    });
    api.post("/events/:id/end", async (c) => {
      const userId = await writer(c);
      return c.json(await service.endNow(userId, uuidParam(c, "id", "活动不存在")));
    });
    api.delete("/events/:id", async (c) => {
      const userId = await writer(c);
      await service.remove(userId, uuidParam(c, "id", "活动不存在"));
      return c.body(null, 204);
    });
    api.post("/events/:id/publish", async (c) =>
      c.json(await service.publish(await writer(c), uuidParam(c, "id", "活动不存在"))),
    );
    api.post("/events/:id/code", async (c) =>
      c.json(await service.resetCode(await writer(c), uuidParam(c, "id", "活动不存在"))),
    );
    api.post("/events/:id/leave", async (c) => {
      await service.leave(await writer(c), uuidParam(c, "id", "活动不存在"));
      return c.body(null, 204);
    });
    api.get("/events/:id/members", async (c) =>
      c.json({ items: await service.members(await signedIn(c), uuidParam(c, "id", "活动不存在")) }),
    );
    api.patch("/events/:id/members/:userId", async (c) => {
      const userId = await writer(c);
      const target = parse(Uuid, c.req.param("userId"));
      const { action } = await jsonBody(c, memberInput);
      await service.setMember(userId, uuidParam(c, "id", "活动不存在"), target, action);
      return c.body(null, 204);
    });
    api.put("/events/:id/members/:userId/duties", async (c) => {
      const userId = await writer(c);
      const target = parse(Uuid, c.req.param("userId"));
      const { duties } = await jsonBody(c, EventDuties);
      await service.setDuties(userId, uuidParam(c, "id", "活动不存在"), target, duties);
      return c.body(null, 204);
    });
    // 含面向人群，只给主办方看；画像和推荐模块在服务端直接用 EventRead
    api.get("/events/:id/context", async (c) => {
      const id = uuidParam(c, "id", "活动不存在");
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
    api.get("/events/:id/posts", async (c) => {
      const kind = PostKind.safeParse(c.req.query("kind"));
      const filter = {
        kind: kind.success ? kind.data : undefined,
        mine: c.req.query("mine") === "1",
      };
      return c.json(
        await plaza.posts(
          uuidParam(c, "id", "活动不存在"),
          await signedIn(c),
          c.req.query("cursor"),
          filter,
        ),
      );
    });
    api.get("/events/:id/posts/:postId", async (c) =>
      c.json(
        await plaza.getPost(
          uuidParam(c, "id", "活动不存在"),
          await signedIn(c),
          uuidParam(c, "postId"),
        ),
      ),
    );
    api.patch("/events/:id/posts/:postId", async (c) => {
      const userId = await writer(c);
      const input = await jsonBody(c, UpdatePost);
      return c.json(
        await plaza.updatePost(
          uuidParam(c, "id", "活动不存在"),
          userId,
          uuidParam(c, "postId"),
          input,
        ),
      );
    });
    api.post("/events/:id/posts", async (c) => {
      const userId = await writer(c);
      return c.json(
        await plaza.createPost(
          uuidParam(c, "id", "活动不存在"),
          userId,
          await jsonBody(c, CreatePost),
        ),
        201,
      );
    });
    api.delete("/events/:id/posts/:postId", async (c) => {
      await plaza.deletePost(
        uuidParam(c, "id", "活动不存在"),
        await writer(c),
        uuidParam(c, "postId"),
      );
      return c.body(null, 204);
    });
    api.put("/events/:id/posts/:postId/pin", async (c) => {
      const userId = await writer(c);
      const { pinned } = await jsonBody(c, PostPin);
      return c.json(
        await plaza.pin(uuidParam(c, "id", "活动不存在"), userId, uuidParam(c, "postId"), pinned),
      );
    });
    api.post("/events/:id/posts/:postId/like", async (c) =>
      c.json(
        await plaza.like(uuidParam(c, "id", "活动不存在"), await writer(c), uuidParam(c, "postId")),
      ),
    );
    api.get("/events/:id/posts/:postId/comments", async (c) =>
      c.json(
        await plaza.comments(
          uuidParam(c, "id", "活动不存在"),
          await signedIn(c),
          uuidParam(c, "postId"),
        ),
      ),
    );
    api.post("/events/:id/posts/:postId/comments", async (c) => {
      const userId = await writer(c);
      const input = await jsonBody(c, CreateComment);
      return c.json(
        await plaza.addComment(
          uuidParam(c, "id", "活动不存在"),
          userId,
          uuidParam(c, "postId"),
          input,
        ),
        201,
      );
    });
    api.delete("/events/:id/posts/:postId/comments/:commentId", async (c) => {
      await plaza.deleteComment(
        uuidParam(c, "id", "活动不存在"),
        await writer(c),
        uuidParam(c, "postId"),
        uuidParam(c, "commentId"),
      );
      return c.body(null, 204);
    });
    api.post("/events/:id/images", async (c) => {
      const userId = await writer(c);
      const bytes = new Uint8Array(await c.req.arrayBuffer());
      const size = { width: Number(c.req.query("w")), height: Number(c.req.query("h")) };
      return c.json(
        await plaza.uploadImage(uuidParam(c, "id", "活动不存在"), userId, bytes, size),
        201,
      );
    });
    api.get("/events/:id/images/:imageId", async (c) => {
      const image = await plaza.image(
        uuidParam(c, "id", "活动不存在"),
        await signedIn(c),
        uuidParam(c, "imageId"),
      );
      // 图片 id 不会变，但只有本场的人能看：浏览器可以缓存，中间的缓存不行
      return c.body(Buffer.from(image.bytes), 200, {
        "Content-Type": image.contentType,
        "Cache-Control": "private, max-age=86400",
        "X-Content-Type-Options": "nosniff",
      });
    });
    api.get("/events/:id/photos", async (c) =>
      c.json(await plaza.photos(uuidParam(c, "id", "活动不存在"), await signedIn(c))),
    );
  };

  return {
    register,
    service,
    plaza,
    read: createEventRead(db, service),
    tools: [...createEventTools(db, service, clock, conversations)],
  };
}
