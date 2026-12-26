import type { Db } from "@jiaoji/db";
import { Uuid } from "@jiaoji/schema";
import { AppError, httpGuards, uuidParam, type ApiModule, type Authenticate } from "@jiaoji/server";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { createNotifyService, type NotifySources } from "./service";

const root = "/events/:eventId/notifications";
const eventId = (c: Parameters<typeof uuidParam>[0]) => uuidParam(c, "eventId", "活动不存在");
const notificationId = (c: Parameters<typeof uuidParam>[0]) => uuidParam(c, "id", "通知不存在");
const pagination = z.strictObject({
  limit: z.coerce.number().int().min(1).max(50).optional(),
  cursor: Uuid.optional(),
});

const limit = bodyLimit({
  maxSize: 1024,
  onError: () => {
    throw new AppError("payload_too_large", "请求太大，请刷新后再试。");
  },
});

export function createNotifyModule(
  db: Db,
  authenticate: Authenticate,
  origin: string,
  sources: NotifySources,
) {
  const service = createNotifyService(db, sources);
  const { signedIn, writer } = httpGuards(authenticate, origin, { sameHost: true });
  const register: ApiModule = (api) => {
    api.use(root + "/*", limit, async (c, next) => {
      c.header("Cache-Control", "no-store");
      await next();
    });
    api.get(root, async (c) => {
      const user = await signedIn(c);
      const parsed = pagination.safeParse(c.req.query());
      if (!parsed.success) throw new AppError("bad_request", "请返回通知列表重新翻页。");
      return c.json(await service.page(user, eventId(c), parsed.data));
    });
    api.get(root + "/:id/open", async (c) =>
      c.json(await service.open(await signedIn(c), eventId(c), notificationId(c))),
    );
    api.post(root + "/:id/read", async (c) => {
      await service.read(await writer(c), eventId(c), notificationId(c));
      return c.body(null, 204);
    });
    api.post(root + "/read-all", async (c) => {
      await service.readAll(await writer(c), eventId(c));
      return c.body(null, 204);
    });
  };
  return { register, service };
}
