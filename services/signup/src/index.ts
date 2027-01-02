/** 报名与成员的路由：凭邀请码报名、名单、审批、退出、身份。 */
import type { Db } from "@jiaoji/db";
import { EventDuties, MemberAction, Uuid } from "@jiaoji/schema";
import { AppError, httpGuards, jsonBody, uuidParam, type ApiModule } from "@jiaoji/server";
import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { createSignupService } from "./service";

export type SignupAuthentication = (request: Request) => Promise<string | null>;

const memberInput = z.object({ action: MemberAction });

function protectMemberRoutes(api: Hono) {
  const limit = bodyLimit({
    maxSize: 64 * 1024,
    onError: () => {
      throw new AppError("payload_too_large", "内容太长了");
    },
  });
  const paths = [
    "/events/:id/leave",
    "/events/:id/members",
    "/events/:id/members/*",
    "/invites/:code/join",
    "/invites/:code/people",
  ];
  for (const path of paths) {
    api.use(path, limit, async (c, next) => {
      c.header("Cache-Control", "no-store");
      await next();
    });
  }
}

const eventId = (c: Parameters<typeof uuidParam>[0]) => uuidParam(c, "id", "活动不存在");
const memberId = (value: string | undefined) => {
  const parsed = Uuid.safeParse(value);
  if (!parsed.success) throw new AppError("validation_failed", "请检查填写的内容");
  return parsed.data;
};

function registerJoining(
  api: Hono,
  service: ReturnType<typeof createSignupService>,
  authenticate: SignupAuthentication,
  writer: ReturnType<typeof httpGuards>["writer"],
) {
  api.get("/invites/:code/people", async (c) =>
    c.json(await service.people(c.req.param("code"), await authenticate(c.req.raw))),
  );
  api.post("/invites/:code/join", async (c) =>
    c.json(await service.join(await writer(c), c.req.param("code"))),
  );
  api.post("/events/:id/leave", async (c) => {
    await service.leave(await writer(c), eventId(c));
    return c.body(null, 204);
  });
}

export function createSignupModule(
  db: Db,
  authenticate: SignupAuthentication,
  /** 写接口只接受来自本站页面的请求 */
  origin: string,
  options: Parameters<typeof createSignupService>[1],
) {
  const service = createSignupService(db, options);
  // 邀请页可能经局域网地址或备用域名打开
  const { signedIn, writer } = httpGuards(authenticate, origin, { sameHost: true });
  const register: ApiModule = (api: Hono) => {
    protectMemberRoutes(api);
    registerJoining(api, service, authenticate, writer);
    api.get("/events/:id/members", async (c) =>
      c.json({ items: await service.members(await signedIn(c), eventId(c)) }),
    );
    api.patch("/events/:id/members/:userId", async (c) => {
      const userId = await writer(c);
      const target = memberId(c.req.param("userId"));
      const { action } = await jsonBody(c, memberInput);
      await service.setMember(userId, eventId(c), target, action);
      return c.body(null, 204);
    });
    api.put("/events/:id/members/:userId/duties", async (c) => {
      const userId = await writer(c);
      const target = memberId(c.req.param("userId"));
      const { duties } = await jsonBody(c, EventDuties);
      await service.setDuties(userId, eventId(c), target, duties);
      return c.body(null, 204);
    });
  };

  return { register, service };
}
