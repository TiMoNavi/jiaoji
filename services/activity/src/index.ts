/** 活动板块的接口和 AI 工具。身份和名单经 event 服务确认。 */
import type { Db } from "@jiaoji/db";
import {
  ActivityAction,
  CreateActivity,
  StartFileUpload,
  UpdateActivity,
  type EVENT_INTERNAL,
  type SIGNUP_INTERNAL,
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
import {
  createActivityService,
  type ActivityEvents,
  type ActivitySignups,
  type ActivityFiles,
} from "./service";
import { createActivityTools } from "./tools";
import { registerReports } from "./moderation/routes";
import { registerFeedback } from "./feedback";

type ActivityRoutes = ReturnType<typeof httpGuards> & {
  service: ReturnType<typeof createActivityService>;
};
function protectActivity(api: Hono) {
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
}

function registerActions(api: Hono, { service, signedIn, writer }: ActivityRoutes) {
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
    return c.json(await service.act(userId, uuidParam(c, "id"), uuidParam(c, "activityId"), input));
  });
}

function registerDownloads(api: Hono, { service, signedIn }: ActivityRoutes) {
  const path = "/events/:id/activities/:activityId/files/:fileId/download";
  api.get(path, async (c) =>
    service.fileDownload(
      await signedIn(c),
      uuidParam(c, "id"),
      uuidParam(c, "activityId"),
      uuidParam(c, "fileId"),
      c.req.raw.signal,
    ),
  );
}

function registerFiles(api: Hono, { service, signedIn, writer }: ActivityRoutes) {
  const BOARD = "/events/:id/activities/:activityId";
  api.get(`${BOARD}/files`, async (c) =>
    c.json(
      await service.fileList(await signedIn(c), uuidParam(c, "id"), uuidParam(c, "activityId")),
    ),
  );
  api.post(`${BOARD}/entries/:entryId/files`, async (c) => {
    const userId = await writer(c);
    const input = await jsonBody(c, StartFileUpload);
    const [eventId, id] = [uuidParam(c, "id"), uuidParam(c, "activityId")];
    return c.json(
      await service.fileStart(userId, eventId, id, uuidParam(c, "entryId"), input),
      201,
    );
  });
  api.post(`${BOARD}/files/:fileId/complete`, async (c) => {
    const userId = await writer(c);
    const [eventId, id] = [uuidParam(c, "id"), uuidParam(c, "activityId")];
    await service.fileComplete(userId, eventId, id, uuidParam(c, "fileId"));
    return c.body(null, 204);
  });
  api.get(`${BOARD}/files/:fileId`, async (c) => {
    const userId = await signedIn(c);
    const [eventId, id] = [uuidParam(c, "id"), uuidParam(c, "activityId")];
    return c.json(await service.fileLink(userId, eventId, id, uuidParam(c, "fileId")));
  });
  api.delete(`${BOARD}/files/:fileId`, async (c) => {
    const userId = await writer(c);
    const [eventId, id] = [uuidParam(c, "id"), uuidParam(c, "activityId")];
    await service.fileRemove(userId, eventId, id, uuidParam(c, "fileId"));
    return c.body(null, 204);
  });
}

function requestedVersion(values: string[] | undefined) {
  if (values === undefined) return;
  const [first] = values;
  if (
    values.length !== 1 ||
    !first ||
    !/^(0|[1-9][0-9]{0,15})$/.test(first) ||
    !Number.isSafeInteger(Number(first))
  )
    throw new AppError("validation_failed", "内容版本无效，请刷新后重试");
  return Number(first);
}

function registerQueries(api: Hono, { service, signedIn }: ActivityRoutes) {
  api.get("/events/:id/activities/:activityId/:query", async (c) => {
    const userId = await signedIn(c);
    const activityId = uuidParam(c, "activityId");
    return c.json(
      await service.query(
        userId,
        uuidParam(c, "id"),
        activityId,
        c.req.param("query"),
        requestedVersion(c.req.queries("v")),
      ),
    );
  });
}
export function createActivityModule(
  db: Db,
  authenticate: (request: Request) => Promise<string | null>,
  origin: string,
  {
    clock = () => new Date(),
    events,
    signups,
    cards,
    files,
  }: {
    clock?: () => Date;
    events: ActivityEvents & Pick<InternalApi<typeof EVENT_INTERNAL>, "hosts">;
    signups: ActivitySignups & Pick<InternalApi<typeof SIGNUP_INTERNAL>, "matchEvent">;
    cards: CardReader;
    /** 不给就没有附件 */
    files?: ActivityFiles;
  },
) {
  const service = createActivityService(db, clock, cards, signups, events, files);
  const { signedIn, writer } = httpGuards(authenticate, origin, { sameHost: true });

  const routes = { service, signedIn, writer };
  const register: ApiModule = (api: Hono) => {
    protectActivity(api);
    registerFeedback(api, { signedIn, writer }, { db, clock, events, signups });
    registerReports(api, { signedIn, writer }, { db, clock, events, signups });
    registerActions(api, routes);
    registerFiles(api, routes);
    registerDownloads(api, routes);
    registerQueries(api, routes);
  };

  return {
    report: service.report,
    register,
    service,
    tools: createActivityTools(events, signups, service, clock),
  };
}
