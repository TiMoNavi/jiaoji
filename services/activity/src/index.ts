/** 活动板块的接口和 AI 工具。身份和名单经 event 服务确认。 */
import type { Db } from "@jiaoji/db";
import {
  ActivityAction,
  CreateActivity,
  UpdateActivity,
  type EVENT_INTERNAL,
  type InternalApi,
} from "@jiaoji/schema";
import {
  AppError,
  type ApiModule,
  type CardReader,
  httpGuards,
  jsonBody,
  uuidParam,
} from "@jiaoji/server";
import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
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
  const { signedIn, writer } = httpGuards(authenticate, origin, { sameHost: true });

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
      c.json(await service.list(await signedIn(c), uuidParam(c, "id"))),
    );
    api.post("/events/:id/activities", async (c) => {
      const userId = await writer(c);
      return c.json(
        await service.create(userId, uuidParam(c, "id"), await jsonBody(c, CreateActivity)),
        201,
      );
    });
    api.patch("/events/:id/activities/:activityId", async (c) => {
      const userId = await writer(c);
      const input = await jsonBody(c, UpdateActivity);
      return c.json(
        await service.update(userId, uuidParam(c, "id"), uuidParam(c, "activityId"), input),
      );
    });
    api.delete("/events/:id/activities/:activityId", async (c) => {
      await service.remove(await writer(c), uuidParam(c, "id"), uuidParam(c, "activityId"));
      return c.body(null, 204);
    });
    api.post("/events/:id/activities/:activityId/actions", async (c) => {
      const userId = await writer(c);
      const input = await jsonBody(c, ActivityAction);
      return c.json(
        await service.act(userId, uuidParam(c, "id"), uuidParam(c, "activityId"), input),
      );
    });
    api.get("/events/:id/activities/:activityId/:query", async (c) => {
      const userId = await signedIn(c);
      const activityId = uuidParam(c, "activityId");
      return c.json(
        await service.query(userId, uuidParam(c, "id"), activityId, c.req.param("query")),
      );
    });
  };

  return { register, service, tools: createActivityTools(events, service, clock) };
}
