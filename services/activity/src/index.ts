/** 活动板块的接口和 AI 工具。身份和名单经 event 服务确认。 */
import type { Db } from "@jiaoji/db";
import {
  ActivityAction,
  CreateActivity,
  UpdateActivity,
  Uuid,
  type EVENT_INTERNAL,
  type InternalApi,
} from "@jiaoji/schema";
import { AppError, type ApiModule, type CardReader } from "@jiaoji/server";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { z } from "zod";
import { createActivityService } from "./service";
import { createActivityTools } from "./tools";

export function createActivityModule(
  db: Db,
  authenticate: (request: Request) => Promise<string | null>,
  origin: string,
  {
    clock = () => new Date(),
    events,
    cards,
  }: {
    clock?: () => Date;
    events: InternalApi<typeof EVENT_INTERNAL>;
    cards: CardReader;
  },
) {
  const service = createActivityService(db, clock, cards, events);

  async function signedIn(c: Context) {
    const userId = await authenticate(c.req.raw);
    if (!userId) throw new AppError("unauthorized", "请先登录");
    return userId;
  }

  /** 写接口只接受本站页面发来的请求 */
  async function writer(c: Context) {
    const sent = c.req.header("Origin");
    const url = new URL(c.req.url);
    const first = (name: string) => c.req.header(name)?.split(",")[0]?.trim();
    const proto = first("X-Forwarded-Proto");
    const protocol = proto === "https" || proto === "http" ? proto : url.protocol.slice(0, -1);
    const current = `${protocol}://${first("X-Forwarded-Host") || url.host}`;
    if (sent !== origin && sent !== current) throw new AppError("forbidden", "请从本站页面提交");
    return signedIn(c);
  }

  async function body<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T>> {
    const value: unknown = await c.req.json().catch(() => {
      throw new AppError("bad_request", "请求体必须是 JSON");
    });
    const result = schema.safeParse(value);
    if (!result.success) {
      throw new AppError("validation_failed", "请检查填写的内容", result.error.issues);
    }
    return result.data;
  }

  function id(c: Context, name: string) {
    const result = Uuid.safeParse(c.req.param(name));
    if (!result.success) throw new AppError("not_found", "内容不存在");
    return result.data;
  }

  const register: ApiModule = (api: Hono) => {
    // 一份完整的日程比别的请求大
    const limit = bodyLimit({
      maxSize: 256 * 1024,
      onError: () => {
        throw new AppError("payload_too_large", "内容太长了");
      },
    });
    for (const path of ["/events/:id/activities", "/events/:id/activities/*"]) {
      api.use(path, limit);
      api.use(path, async (c, next) => {
        c.header("Cache-Control", "no-store");
        await next();
      });
    }
    api.get("/events/:id/activities", async (c) =>
      c.json(await service.list(await signedIn(c), id(c, "id"))),
    );
    api.post("/events/:id/activities", async (c) => {
      const userId = await writer(c);
      return c.json(await service.create(userId, id(c, "id"), await body(c, CreateActivity)), 201);
    });
    api.patch("/events/:id/activities/:activityId", async (c) => {
      const userId = await writer(c);
      const input = await body(c, UpdateActivity);
      return c.json(await service.update(userId, id(c, "id"), id(c, "activityId"), input));
    });
    api.delete("/events/:id/activities/:activityId", async (c) => {
      await service.remove(await writer(c), id(c, "id"), id(c, "activityId"));
      return c.body(null, 204);
    });
    api.post("/events/:id/activities/:activityId/actions", async (c) => {
      const userId = await writer(c);
      const input = await body(c, ActivityAction);
      return c.json(await service.act(userId, id(c, "id"), id(c, "activityId"), input));
    });
    api.get("/events/:id/activities/:activityId/:query", async (c) => {
      const userId = await signedIn(c);
      const activityId = id(c, "activityId");
      return c.json(await service.query(userId, id(c, "id"), activityId, c.req.param("query")));
    });
  };

  return { register, service, tools: createActivityTools(events, service, clock) };
}
