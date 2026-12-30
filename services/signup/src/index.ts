/** 报名与成员的路由：凭邀请码报名、审批、退出、身份。 */
import type { Db } from "@jiaoji/db";
import { EventDuties, MemberAction, MemberState, Uuid } from "@jiaoji/schema";
import { AppError, httpGuards, jsonBody, uuidParam, type ApiModule } from "@jiaoji/server";
import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { createSignupService } from "./service";

export type SignupAuthentication = (request: Request) => Promise<string | null>;

const cancelInput = z.strictObject({ action: z.literal("undo"), decision_id: Uuid });
const memberInput = z.union([
  cancelInput,
  z.strictObject({
    action: MemberAction.or(z.literal("promote")),
    expected_state: MemberState.optional(),
    undoable: z.boolean().optional(),
  }),
]);
const batchInput = z.union([
  cancelInput,
  z.strictObject({
    action: z.enum(["approve", "reject", "remove", "promote"]),
    expected_state: MemberState.optional(),
    user_ids: z.array(Uuid).min(1).max(1000),
    undoable: z.literal(true).optional(),
  }),
]);

function protectMemberRoutes(api: Hono) {
  const limit = bodyLimit({
    maxSize: 64 * 1024,
    onError: () => {
      throw new AppError("payload_too_large", "内容太长了");
    },
  });
  const paths = ["/events/:id/leave", "/events/:id/members/*", "/invites/:code/join"];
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
  writer: ReturnType<typeof httpGuards>["writer"],
) {
  api.post("/invites/:code/join", async (c) =>
    c.json(await service.join(await writer(c), c.req.param("code"))),
  );
  api.post("/events/:id/leave", async (c) => {
    await service.leave(await writer(c), eventId(c));
    return c.body(null, 204);
  });
}

function registerChanges(
  api: Hono,
  service: ReturnType<typeof createSignupService>,
  writer: ReturnType<typeof httpGuards>["writer"],
) {
  api.patch("/events/:id/members/batch", async (c) => {
    const by = await writer(c);
    const id = eventId(c);
    const input = await jsonBody(c, batchInput);
    if (input.action === "undo") {
      await service.undo(by, id, input.decision_id);
      return c.body(null, 204);
    }
    const decision = await service.requestAction({
      by,
      eventId: id,
      ids: input.user_ids,
      action: input.action,
      expected_state: input.expected_state,
      undoable: true,
    });
    return decision ? c.json({ decision }, 202) : c.body(null, 204);
  });
  api.patch("/events/:id/members/:userId", async (c) => {
    const by = await writer(c);
    const id = eventId(c);
    const target = memberId(c.req.param("userId"));
    const input = await jsonBody(c, memberInput);
    if (input.action === "undo") {
      await service.undo(by, id, input.decision_id, target);
      return c.body(null, 204);
    }
    const decision = await service.requestAction({ by, eventId: id, ids: [target], ...input });
    return decision ? c.json({ decision }, 202) : c.body(null, 204);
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
  const { writer } = httpGuards(authenticate, origin, { sameHost: true });
  const register: ApiModule = (api: Hono) => {
    protectMemberRoutes(api);
    registerJoining(api, service, writer);
    registerChanges(api, service, writer);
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
