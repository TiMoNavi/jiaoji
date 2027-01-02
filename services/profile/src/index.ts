/**
 * 画像模块（任务 21）：服务 + MCP 工具 + 本人的操作接口 + 别人看到的页面。
 *
 * 本人的操作（点选、确认、编辑、发布）只在这里有接口，没有对应的 AI 工具：
 * 发布、确认、放宽可见范围都只能由人在界面上点击（CLAUDE.md 的规则）。
 */
import type { CONTACT_INTERNAL, SIGNUP_INTERNAL, InternalApi } from "@jiaoji/schema";

import type { Db } from "@jiaoji/db";
import { publishedView, previewView } from "./service/visibility";
import {
  Audience,
  AiUse,
  FactId,
  Handle,
  PublishProfileInput,
  SaveProfileFirstStep,
  SaveProfileRegistration,
  ProfilePreviewQuery,
  Uuid,
} from "@jiaoji/schema";

import { bodyLimit } from "hono/body-limit";
import type { Hono } from "hono";
import { z } from "zod";
import { AppError, httpGuards, jsonBody } from "@jiaoji/server";
import type { ApiModule } from "@jiaoji/server";
import { createProfileService } from "./service";
import type { ServiceOptions } from "./service";
import { createProfileTools } from "./tools";
import { registerPhotos } from "./photos";
import { requestedEvent } from "./event-query";

export { createProfileService, createProfileTools };
export type { ProfileService } from "./service";

const pickInput = z.object({ choices: z.array(z.string().max(40)).min(1).max(8) });
const idsInput = z.object({ facts: z.array(FactId).min(1).max(50) });
const editInput = z
  .strictObject({
    text: z.string().min(1).max(500).optional(),
    data: z.record(z.string(), z.unknown()).optional(),
    /** 放宽或收紧可见范围，只有本人能做 */
    audience: Audience.optional(),
    aiUse: z
      .array(AiUse)
      .max(3)
      .refine((items) => new Set(items).size === items.length)
      .optional(),
  })
  .refine((input) => Object.keys(input).length > 0);

export type ProfileRoutesOptions = ServiceOptions & {
  contacts: Pick<InternalApi<typeof CONTACT_INTERNAL>, "connected">;
  signups: Pick<InternalApi<typeof SIGNUP_INTERNAL>, "sharedEvent"> &
    Partial<Pick<InternalApi<typeof SIGNUP_INTERNAL>, "activeMembers">>;
};
export type Authenticate = (request: Request) => Promise<string | null>;
type ProfileHandlers = ReturnType<typeof createProfileService>;
type ProfileGuards = ReturnType<typeof httpGuards>;

function protectDraft(api: Hono) {
  for (const path of ["/me/profile/*"]) {
    api.use(
      path,
      bodyLimit({
        maxSize: 64 * 1024,
        onError: () => {
          throw new AppError("payload_too_large", "内容太长了");
        },
      }),
    );
    api.use(path, async (c, next) => {
      c.header("Cache-Control", "no-store");
      await next();
    });
  }
}

function registerDraft(api: Hono, profiles: ProfileHandlers, { signedIn, writer }: ProfileGuards) {
  api.get("/me/profile/first-step", async (c) => {
    const userId = await signedIn(c);
    const service = await profiles.forEvent(userId, requestedEvent(c));
    return c.json(await service.readFirstStep(userId));
  });
  api.put("/me/profile/first-step", async (c) => {
    const userId = await writer(c);
    const service = await profiles.forEvent(userId, requestedEvent(c));
    const body = await jsonBody(c, SaveProfileFirstStep);
    return c.json(await service.saveFirstStep(userId, body));
  });
  api.put("/me/profile/registration", async (c) => {
    const userId = await writer(c);
    const event = requestedEvent(c);
    if (!event) throw new AppError("validation_failed", "请从报名的活动重新进入");
    const body = await jsonBody(c, SaveProfileRegistration);
    const service = await profiles.forEvent(userId, event);
    await service.saveRegistration(userId, body);
    return c.json(await service.view(userId));
  });
  // 草稿（本人视图）、阶段、清单、待确认、最近的卡片
  api.get("/me/profile/draft", async (c) => {
    const userId = await signedIn(c);
    const service = await profiles.forEvent(userId, requestedEvent(c));
    return c.json(await service.view(userId));
  });
  // 本人在选项卡上点选：服务端直接写入
  api.post("/me/profile/cards/:id/pick", async (c) => {
    const userId = await writer(c);
    const service = await profiles.forEvent(userId, requestedEvent(c));
    const { choices } = await jsonBody(c, pickInput);
    const result = await service.pick(userId, c.req.param("id"), choices);
    return c.json({ ...result, ...(await service.view(userId)) });
  });
}

function registerFacts(api: Hono, profiles: ProfileHandlers, { writer }: ProfileGuards) {
  // 本人点“对” / “不要” / 自己改
  api.post("/me/profile/facts/confirm", async (c) => {
    const userId = await writer(c);
    const service = await profiles.forEvent(userId, requestedEvent(c));
    await service.confirm(userId, (await jsonBody(c, idsInput)).facts);
    return c.json(await service.view(userId));
  });
  api.post("/me/profile/facts/reject", async (c) => {
    const userId = await writer(c);
    const service = await profiles.forEvent(userId, requestedEvent(c));
    await service.reject(userId, (await jsonBody(c, idsInput)).facts);
    return c.json(await service.view(userId));
  });
  api.patch("/me/profile/facts/:id", async (c) => {
    const userId = await writer(c);
    const service = await profiles.forEvent(userId, requestedEvent(c));
    const id = FactId.safeParse(c.req.param("id"));
    if (!id.success) throw new AppError("not_found", "找不到这条内容");
    await service.userEdit(userId, id.data, await jsonBody(c, editInput));
    return c.json(await service.view(userId));
  });
}

function registerPublish(api: Hono, profiles: ProfileHandlers, { writer }: ProfileGuards) {
  api.post("/me/profile/publish", async (c) => {
    const userId = await writer(c);
    const input = c.req.raw.body
      ? await jsonBody(c, PublishProfileInput).catch((error: unknown) => {
          if (error instanceof AppError && error.code === "validation_failed")
            throw new AppError(
              error.code,
              "发布信息有误，请重新打开画像预览并核对账号和内容。",
              error.details,
            );
          throw error;
        })
      : PublishProfileInput.parse({});
    // 另一窗口可能已切换账号，两份草稿的版本号也可能相同。
    if (input.owner_id !== undefined && input.owner_id.toLowerCase() !== userId.toLowerCase())
      throw new AppError("conflict", "登录账号已变化，请重新打开画像预览再发布。");
    const service = await profiles.forEvent(userId, requestedEvent(c));
    const result = await service.publish(
      userId,
      input.public_page,
      input.request_id,
      input.draft_version,
      input.confirmed_summaries,
    );
    return c.json({ ...result, ...(await service.view(userId)) });
  });
}

function registerPublicProfile(
  api: Hono,
  service: ProfileHandlers,
  authenticate: Authenticate,
  options: ProfileRoutesOptions,
) {
  const { identity } = options;

  // 别人打开的画像页：冻结的已发布版本，按访问者裁剪
  api.get("/profiles/:handle/page", async (c) => {
    c.header("Cache-Control", "no-store");
    const handle = Handle.safeParse(c.req.param("handle"));
    if (!handle.success) throw new AppError("not_found", "没有这个主页");
    const owner = await identity.byHandle(handle.data);
    if (!owner || owner.status !== "active") throw new AppError("not_found", "没有这个主页");
    const viewerId = await authenticate(c.req.raw);
    const event = Uuid.optional().safeParse(c.req.query("event_id"));
    if (!event.success) throw new AppError("validation_failed", "请检查活动编号");
    const view = await publishedView(
      service,
      options,
      viewerId,
      owner.id,
      event.data?.toLowerCase(),
    );
    if (!view) throw new AppError("not_found", "没有这个主页");
    return c.json(view);
  });
}

export function createProfileModule(
  db: Db,
  authenticate: (request: Request) => Promise<string | null>,
  /** 写接口只接受来自本站页面的请求 */
  origin: string,
  options: ProfileRoutesOptions,
) {
  const service = createProfileService(db, options);
  const guards = httpGuards(authenticate, origin);
  const register: ApiModule = (api: Hono) => {
    protectDraft(api);
    registerDraft(api, service, guards);
    registerFacts(api, service, guards);
    registerPublish(api, service, guards);
    registerPhotos(api, db, service, options, authenticate, guards);
    api.get("/me/profile/preview", async (c) => {
      const user = await guards.signedIn(c);
      const eventId = requestedEvent(c);
      const input = ProfilePreviewQuery.safeParse({ ...c.req.query(), event_id: eventId });
      if (!input.success) throw new AppError("validation_failed", "请选择预览版本和查看范围");
      return c.json(await previewView(service, options, user, input.data));
    });
    registerPublicProfile(api, service, authenticate, options);
  };
  return { register, service, tools: createProfileTools(db, service, options.conversations) };
}
