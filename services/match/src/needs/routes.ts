import { ChangeEventNeed, CreateEventNeed, StopEventNeed } from "@jiaoji/schema";
import { AppError, httpGuards, jsonBody, uuidParam, type ApiModule } from "@jiaoji/server";
import type { Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { NeedsService } from "./service";

const path = "/match/events/:eventId/needs";
const eventId = (c: Context) => uuidParam(c, "eventId", "活动不存在");
const needId = (c: Context) => uuidParam(c, "id", "找不到这条本场需要");
const limit = bodyLimit({
  maxSize: 8 * 1024,
  onError: () => {
    throw new AppError("payload_too_large", "内容太长了，请精简后重试");
  },
});

export function createNeedsModule(
  service: NeedsService,
  authenticate: (r: Request) => Promise<string | null>,
  origin: string,
): ApiModule {
  const { writer, signedIn } = httpGuards(authenticate, origin, { sameHost: true });
  return (api) => {
    api.use(path + "/*", limit, async (c, next) => {
      c.header("Cache-Control", "private, no-store");
      await next();
    });
    api.get(path, async (c) => c.json(await service.own(await signedIn(c), eventId(c))));
    api.get(path + "/members/:memberId", async (c) => {
      const user = await signedIn(c);
      return c.json(await service.member(user, eventId(c), uuidParam(c, "memberId")));
    });
    api.post(path, async (c) => {
      const user = await writer(c);
      return c.json(await service.create(user, eventId(c), await jsonBody(c, CreateEventNeed)));
    });
    api.patch(path + "/:id", async (c) => {
      const user = await writer(c);
      return c.json(
        await service.update(user, eventId(c), needId(c), await jsonBody(c, ChangeEventNeed)),
      );
    });
    api.post(path + "/:id/stop", async (c) => {
      const user = await writer(c);
      return c.json(
        await service.stop(user, eventId(c), needId(c), await jsonBody(c, StopEventNeed)),
      );
    });
  };
}
