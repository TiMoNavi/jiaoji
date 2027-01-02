/**
 * 活动模块的路由。接口说明见 ./README.md。
 */
import { type Conversations, httpGuards, jsonBody, uuidParam } from "@jiaoji/server";
import type { Db } from "@jiaoji/db";

import { EventCreate, EventEdit, POST_IMAGE_BYTES, Uuid } from "@jiaoji/schema";

import { memoryRateLimiter, type RateLimiter } from "@jiaoji/service-kit";
import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { AppError } from "@jiaoji/server";
import type { ApiModule } from "@jiaoji/server";
import type { EventDrafter } from "./draft";
import type { ObjectStore } from "@jiaoji/server";
import { type CardReader } from "@jiaoji/server";
import { createPlazaService } from "./plaza";
import { registerPlazaRoutes } from "./plaza/routes";
import { createEventRead, createEventService, type EventSignups } from "./service";
import { registerPhaseRoutes } from "./phases/routes";
import { createEventTools } from "./tools";

export { createEventRead, createEventService, createEventTools };
export { createDrafterFromEnv, createModelDrafter } from "./draft";

export type EventAuthentication = (request: Request) => Promise<string | null>;

const draftInput = z.object({ idea: z.string().trim().min(2).max(500) });
/** 每人每 10 分钟最多让 AI 起草几次 */
export const DRAFT_RULE = { limit: 10, windowMs: 10 * 60 * 1000 };

type EventRoutes = ReturnType<typeof httpGuards> & {
  service: ReturnType<typeof createEventService>;
  plaza: ReturnType<typeof createPlazaService>;
  drafter?: EventDrafter;
  countDraft: (userId: string) => Promise<void>;
  conversations: Conversations;
};
function protectEvent(api: Hono) {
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
  for (const path of ["/events", "/events/*"]) {
    api.use(path, (c, next) =>
      c.req.method === "POST" && /\/events\/[^/]+\/images$/.test(c.req.path)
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
}

function registerDraft(
  api: Hono,
  { service, signedIn, writer, drafter, countDraft, conversations }: EventRoutes,
) {
  api.get("/events", async (c) => c.json(await service.mine(await signedIn(c))));
  api.post("/events", async (c) => {
    const userId = await writer(c);
    return c.json(await service.create(userId, await jsonBody(c, EventCreate)), 201);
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
}

function registerConversation(api: Hono, { service, writer }: EventRoutes) {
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
}

function registerSetup(api: Hono, { service, signedIn, writer }: EventRoutes) {
  api.get("/events/:id/setup", async (c) =>
    c.json(await service.setup(await signedIn(c), uuidParam(c, "id", "活动不存在"))),
  );
  api.post("/events/:id/setup/resume", async (c) =>
    c.json(await service.resume(await writer(c), uuidParam(c, "id", "活动不存在"))),
  );
  api.post("/events/:id/duplicate", async (c) => {
    const userId = await writer(c);
    const request = z.uuid().optional().safeParse(c.req.query("request_id"));
    if (!request.success) throw new AppError("validation_failed", "请使用有效的操作编号");
    return c.json(
      await service.duplicate(userId, uuidParam(c, "id", "活动不存在"), request.data),
      201,
    );
  });
}

function registerEvent(api: Hono, { service, signedIn, writer }: EventRoutes) {
  api.get("/events/:id", async (c) =>
    c.json(await service.get(await signedIn(c), uuidParam(c, "id", "活动不存在"))),
  );
  api.patch("/events/:id", async (c) => {
    const userId = await writer(c);
    return c.json(
      await service.update(userId, uuidParam(c, "id", "活动不存在"), await jsonBody(c, EventEdit)),
    );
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
}

function registerContext(api: Hono, { service, signedIn }: EventRoutes) {
  // 含面向人群，只给主办方看；画像和推荐模块在服务端直接用 EventRead
  api.get("/events/:id/context", async (c) => {
    const id = uuidParam(c, "id", "活动不存在");
    await service.get(await signedIn(c), id);
    const context = await service.context(id);
    if (!context) throw new AppError("not_found", "活动还没有发布");
    return c.json(context);
  });
}

type EventModuleOptions = {
  rosters: Parameters<typeof createEventService>[6];
  activities?: Parameters<typeof createEventService>[7];
  clock?: () => Date;
  drafter?: EventDrafter;
  objects?: ObjectStore;
  conversations: Conversations;
  signups: EventSignups;
  cards: CardReader;
  /** 起草限频；多实例部署要传 Redis 版 */
  drafts?: RateLimiter;
};
function registerRoutes(routes: EventRoutes): ApiModule {
  const register: ApiModule = (api: Hono) => {
    protectEvent(api);
    registerDraft(api, routes);
    registerConversation(api, routes);
    registerEvent(api, routes);
    registerSetup(api, routes);
    registerContext(api, routes);
    registerPhaseRoutes(api, routes);
    registerPlazaRoutes(api, routes);
  };
  return register;
}

function draftCounter(drafts: RateLimiter, clock: () => Date) {
  return async function countDraft(userId: string) {
    if (!(await drafts.take(userId, clock().getTime()))) {
      throw new AppError("rate_limited", "起草得太频繁了，过一会儿再试");
    }
  };
}

export function createEventModule(
  db: Db,
  authenticate: EventAuthentication,
  /** 写接口只接受来自本站页面的请求 */
  origin: string,
  options: EventModuleOptions,
) {
  const {
    clock = () => new Date(),
    drafter,
    objects,
    conversations,
    signups,
    cards,
    drafts = memoryRateLimiter(DRAFT_RULE),
  } = options;
  const service = createEventService(
    db,
    clock,
    objects,
    conversations,
    signups,
    cards,
    options.rosters,
    options.activities,
  );
  const plaza = createPlazaService(db, { clock, objects, cards, signups });
  const countDraft = draftCounter(drafts, clock);
  // 邀请页可能经局域网地址或备用域名打开
  const { signedIn, writer } = httpGuards(authenticate, origin, { sameHost: true });
  const routes = { service, plaza, signedIn, writer, drafter, countDraft, conversations };
  const register = registerRoutes(routes);
  return {
    register,
    service,
    plaza,
    read: createEventRead(signups, service),
    tools: [...createEventTools(db, service, clock, conversations)],
  };
}
