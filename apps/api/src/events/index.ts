/**
 * 活动模块的路由。接口说明见 ./README.md。
 */
import type { Db } from "@jiaoji/db";
import { conversations } from "@jiaoji/db";
import { EventEdit, MemberAction, Uuid } from "@jiaoji/schema";
import { and, eq, isNull } from "drizzle-orm";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { AppError } from "../app";
import type { ApiModule } from "../app";
import type { EventDrafter } from "./draft";
import { createEventRead, createEventService } from "./service";
import { createEventTools } from "./tools";

export { createEventRead, createEventService, createEventTools };
export { createDrafterFromEnv, createModelDrafter } from "./draft";

export type EventAuthentication = (request: Request) => Promise<string | null>;

const memberInput = z.object({ action: MemberAction });
const draftInput = z.object({ idea: z.string().trim().min(2).max(500) });
/** 每人每 10 分钟最多让 AI 起草几次 */
const DRAFT_LIMIT = 10;
const DRAFT_WINDOW = 10 * 60 * 1000;

export function createEventModule(
  db: Db,
  authenticate: EventAuthentication,
  /** 写接口只接受来自本站页面的请求 */
  origin: string,
  { clock = () => new Date(), drafter }: { clock?: () => Date; drafter?: EventDrafter } = {},
) {
  const service = createEventService(db, clock);
  const drafted = new Map<string, number[]>();

  function countDraft(userId: string) {
    const now = clock().getTime();
    const recent = (drafted.get(userId) ?? []).filter((at) => now - at < DRAFT_WINDOW);
    if (recent.length >= DRAFT_LIMIT) {
      throw new AppError("rate_limited", "起草得太频繁了，过一会儿再试");
    }
    drafted.set(userId, [...recent, now]);
  }

  async function signedIn(c: Context) {
    const userId = await authenticate(c.req.raw);
    if (!userId) throw new AppError("unauthorized", "请先登录");
    return userId;
  }

  async function writer(c: Context) {
    if (c.req.header("Origin") !== origin) throw new AppError("forbidden", "请从本站页面提交");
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

  const register: ApiModule = (api: Hono) => {
    const limit = bodyLimit({
      maxSize: 64 * 1024,
      onError: () => {
        throw new AppError("payload_too_large", "内容太长了");
      },
    });
    for (const path of ["/events", "/events/*", "/invites/*"]) {
      api.use(path, limit);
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
      countDraft(userId);
      return c.json(await drafter(idea));
    });
    // 对话里正在起草的活动，给右栏预览用。路径里的不是活动编号，要排在 :id 之前
    api.get("/events/by-conversation/:conversationId", async (c) => {
      const userId = await signedIn(c);
      const id = Uuid.safeParse(c.req.param("conversationId"));
      if (!id.success) throw new AppError("not_found", "对话不存在");
      const [conversation] = await db
        .select({ eventId: conversations.eventId })
        .from(conversations)
        .where(
          and(
            eq(conversations.id, id.data),
            eq(conversations.userId, userId),
            eq(conversations.module, "event"),
            isNull(conversations.deletedAt),
          ),
        );
      if (!conversation?.eventId) throw new AppError("not_found", "这场对话还没有开始起草活动");
      return c.json(await service.get(userId, conversation.eventId));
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
  };

  return {
    register,
    service,
    read: createEventRead(db, service),
    tools: createEventTools(db, service, clock),
  };
}
