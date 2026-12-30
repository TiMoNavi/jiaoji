/**
 * 活动模块的路由。接口说明见 ./README.md。
 */
import { httpGuards, jsonBody, uuidParam } from "@jiaoji/server";
import type { Db } from "@jiaoji/db";

import {
  CancelEvent,
  EventCreate,
  EventEdit,
  POST_IMAGE_BYTES,
  PublishPreview,
  Uuid,
} from "@jiaoji/schema";

import { memoryRateLimiter, type RateLimiter } from "@jiaoji/service-kit";
import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { AppError } from "@jiaoji/server";
import type { ApiModule } from "@jiaoji/server";
import type { EventDrafter } from "./draft";
import { createRecap } from "./recap";
import type { ObjectStore } from "@jiaoji/server";
import { type CardReader } from "@jiaoji/server";
import { createPlazaService } from "./plaza";
import { registerPlazaRoutes } from "./plaza/routes";
import { createEventRead, createEventService, type EventSignups } from "./service";
import { registerUpdates } from "./updates/stream";
import type { UpdateFeed } from "./updates/feed";
import { registerPhaseRoutes } from "./phases/routes";
import { createEventTools } from "./tools";

export { createEventRead, createEventService, createEventTools };
export { createDrafterFromEnv, createModelDrafter } from "./draft";

export type EventAuthentication = (request: Request) => Promise<string | null>;

const draftInput = z.object({ idea: z.string().trim().min(2).max(500) });
const writingAccount = z.object({ expected_user_id: Uuid.optional() });
function confirmAccount(userId: string, expected?: string) {
  if (expected && expected.toLowerCase() !== userId.toLowerCase())
    throw new AppError("conflict", "登录账号已变化，请刷新活动表单后再保存");
}
/** 每人每 10 分钟最多让 AI 起草几次 */
export const DRAFT_RULE = { limit: 10, windowMs: 10 * 60 * 1000 };

type EventRoutes = ReturnType<typeof httpGuards> & {
  updates?: UpdateFeed;
  signups: EventSignups;
  service: ReturnType<typeof createEventService>;
  plaza: ReturnType<typeof createPlazaService>;
  recap: ReturnType<typeof createRecap>;
  drafter?: EventDrafter;
  countDraft: (userId: string) => Promise<void>;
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

function registerDraft(api: Hono, routes: EventRoutes) {
  const { service, signedIn, writer, drafter, countDraft, recap } = routes;
  api.get("/events", async (c) => c.json(await service.mine(await signedIn(c))));
  api.post("/events", async (c) => {
    const userId = await writer(c);
    const { expected_user_id, ...edit } = await jsonBody(c, EventCreate.and(writingAccount));
    confirmAccount(userId, expected_user_id);
    return c.json(await service.create(userId, edit), 201);
  });
  // 只返回建议内容，不写数据库；主办方改过、保存了才算数
  api.post("/events/ai-draft", async (c) => {
    const userId = await writer(c);
    const { idea } = await jsonBody(c, draftInput);
    if (!drafter) throw new AppError("unavailable", "AI 起草还没有开通，直接填表就行");
    await countDraft(userId);
    return c.json(await drafter(idea, c.req.raw.signal));
  });
  api.post("/events/:id/recap", async (c) => {
    const userId = await writer(c);
    const id = uuidParam(c, "id", "活动不存在");
    if (await c.req.text()) await jsonBody(c, z.strictObject({}));
    await countDraft(userId);
    return c.json(await recap(id, userId, () => signedIn(c), c.req.raw.signal));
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
    const { expected_user_id, ...edit } = await jsonBody(c, EventEdit.and(writingAccount));
    confirmAccount(userId, expected_user_id);
    return c.json(await service.update(userId, uuidParam(c, "id", "活动不存在"), edit));
  });
  api.post("/events/:id/cancel", async (c) => {
    const userId = await writer(c);
    const id = uuidParam(c, "id", "活动不存在");
    return c.json(await service.cancel(userId, id, await jsonBody(c, CancelEvent)));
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
  api.post("/events/:id/publish", async (c) => {
    const userId = await writer(c);
    const id = uuidParam(c, "id", "活动不存在");
    // Node 也会为空的 POST 提供流。仅旧后台的空请求体不带三屏预览。
    const preview = (await c.req.text()) ? await jsonBody(c, PublishPreview) : undefined;
    return c.json(await service.publish(userId, id, preview));
  });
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
  updates?: UpdateFeed;
  rosters: Parameters<typeof createEventService>[5];
  activities?: Parameters<typeof createEventService>[6];
  clock?: () => Date;
  drafter?: EventDrafter;
  objects?: ObjectStore;
  signups: EventSignups;
  cards: CardReader;
  /** 起草限频；多实例部署要传 Redis 版 */
  drafts?: RateLimiter;
};
function registerRoutes(routes: EventRoutes): ApiModule {
  const register: ApiModule = (api: Hono) => {
    protectEvent(api);
    registerDraft(api, routes);
    registerEvent(api, routes);
    registerSetup(api, routes);
    registerContext(api, routes);
    registerUpdates(api, routes);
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
    signups,
    cards,
    drafts = memoryRateLimiter(DRAFT_RULE),
  } = options;
  const { rosters, activities, updates } = options;
  const service = createEventService(db, clock, objects, signups, cards, rosters, activities);
  const plaza = createPlazaService(db, { clock, objects, cards, signups });
  const countDraft = draftCounter(drafts, clock);
  // 邀请页可能经局域网地址或备用域名打开
  const guards = httpGuards(authenticate, origin, { sameHost: true });
  const register = registerRoutes({
    recap: createRecap({ db, signups, activities, clock, compose: drafter?.recap }),
    service,
    plaza,
    ...guards,
    drafter,
    countDraft,
    signups,
    updates,
  });
  return {
    register,
    service,
    plaza,
    read: createEventRead(signups, service),
    tools: [...createEventTools(service, clock)],
  };
}
