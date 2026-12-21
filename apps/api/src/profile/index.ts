/**
 * 画像模块（任务 21）：服务 + MCP 工具 + 本人的操作接口 + 别人看到的页面。
 *
 * 本人的操作（点选、确认、编辑、发布）只在这里有接口，没有对应的 AI 工具：
 * 发布、确认、放宽可见范围都只能由人在界面上点击（CLAUDE.md 的规则）。
 */
import { contactGrants, eventMembers, users } from "@jiaoji/db";
import type { Db } from "@jiaoji/db";
import { filterProfile } from "@jiaoji/policy";
import { AgeBand, Audience, FactId, Handle } from "@jiaoji/schema";
import type { Viewer } from "@jiaoji/schema";
import { and, eq, inArray, or } from "drizzle-orm";
import { bodyLimit } from "hono/body-limit";
import type { Context, Hono } from "hono";
import { z } from "zod";
import { AppError } from "../app";
import type { ApiModule } from "../app";
import { createProfileService } from "./service";
import type { ServiceOptions } from "./service";
import { createProfileTools } from "./tools";

export { createProfileService, createProfileTools };
export type { ProfileService } from "./service";

const pickInput = z.object({ choices: z.array(z.string().max(40)).min(1).max(8) });
const idsInput = z.object({ facts: z.array(FactId).min(1).max(50) });
const editInput = z.object({
  text: z.string().min(1).max(500).optional(),
  data: z.record(z.string(), z.unknown()).optional(),
  /** 放宽或收紧可见范围，只有本人能做 */
  audience: Audience.optional(),
});

export function createProfileModule(
  db: Db,
  authenticate: (request: Request) => Promise<string | null>,
  /** 写接口只接受来自本站页面的请求 */
  origin: string,
  options: ServiceOptions = {},
) {
  const service = createProfileService(db, options);

  async function signedIn(c: Context) {
    const userId = await authenticate(c.req.raw);
    if (!userId) throw new AppError("unauthorized", "请先登录");
    return userId;
  }
  async function writer(c: Context) {
    if (c.req.header("Origin") !== origin) throw new AppError("forbidden", "请从本站页面提交");
    return signedIn(c);
  }
  async function body<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T>> {
    const value: unknown = await c.req.json().catch(() => {
      throw new AppError("bad_request", "请求体必须是 JSON");
    });
    const result = schema.safeParse(value);
    if (!result.success)
      throw new AppError("validation_failed", "请检查填写的内容", result.error.issues);
    return result.data;
  }

  /** 同一场活动的有效成员；返回共同的活动（给访客视图当 eventId） */
  async function sharedEvent(a: string, b: string): Promise<string | null> {
    const mine = await db
      .select({ id: eventMembers.eventId })
      .from(eventMembers)
      .where(and(eq(eventMembers.userId, a), eq(eventMembers.state, "active")));
    if (!mine.length) return null;
    const [hit] = await db
      .select({ id: eventMembers.eventId })
      .from(eventMembers)
      .where(
        and(
          eq(eventMembers.userId, b),
          eq(eventMembers.state, "active"),
          inArray(
            eventMembers.eventId,
            mine.map((r) => r.id),
          ),
        ),
      )
      .limit(1);
    return hit?.id ?? null;
  }
  async function connected(a: string, b: string) {
    const [hit] = await db
      .select({ id: contactGrants.id })
      .from(contactGrants)
      .where(
        and(
          eq(contactGrants.status, "accepted"),
          or(
            and(eq(contactGrants.requesterId, a), eq(contactGrants.targetId, b)),
            and(eq(contactGrants.requesterId, b), eq(contactGrants.targetId, a)),
          ),
        ),
      )
      .limit(1);
    return Boolean(hit);
  }

  const register: ApiModule = (api: Hono) => {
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

    // 草稿（本人视图）、阶段、清单、待确认、最近的卡片
    api.get("/me/profile/draft", async (c) => c.json(await service.view(await signedIn(c))));
    // 本人在选项卡上点选：服务端直接写入
    api.post("/me/profile/cards/:id/pick", async (c) => {
      const userId = await writer(c);
      const { choices } = await body(c, pickInput);
      const result = await service.pick(userId, c.req.param("id"), choices);
      return c.json({ ...result, ...(await service.view(userId)) });
    });
    // 本人点“对” / “不要” / 自己改
    api.post("/me/profile/facts/confirm", async (c) => {
      const userId = await writer(c);
      await service.confirm(userId, (await body(c, idsInput)).facts);
      return c.json(await service.view(userId));
    });
    api.post("/me/profile/facts/reject", async (c) => {
      const userId = await writer(c);
      await service.reject(userId, (await body(c, idsInput)).facts);
      return c.json(await service.view(userId));
    });
    api.patch("/me/profile/facts/:id", async (c) => {
      const userId = await writer(c);
      const id = FactId.safeParse(c.req.param("id"));
      if (!id.success) throw new AppError("not_found", "找不到这条内容");
      await service.userEdit(userId, id.data, await body(c, editInput));
      return c.json(await service.view(userId));
    });
    // 发布只能由本人点击
    api.post("/me/profile/publish", async (c) => {
      const userId = await writer(c);
      const result = await service.publish(userId);
      return c.json({ ...result, ...(await service.view(userId)) });
    });

    // 别人打开的画像页：冻结的已发布版本，按访问者裁剪
    api.get("/profiles/:handle/page", async (c) => {
      c.header("Cache-Control", "no-store");
      const handle = Handle.safeParse(c.req.param("handle"));
      if (!handle.success) throw new AppError("not_found", "没有这个主页");
      const [owner] = await db.select().from(users).where(eq(users.handle, handle.data));
      if (!owner || owner.status !== "active") throw new AppError("not_found", "没有这个主页");
      const viewerId = await authenticate(c.req.raw);
      let viewer: Viewer = { kind: "anyone" };
      let shared = false;
      if (viewerId === owner.id) viewer = { kind: "owner" };
      else if (viewerId) {
        const eventId = await sharedEvent(viewerId, owner.id);
        shared = eventId !== null;
        if (await connected(viewerId, owner.id))
          viewer = { kind: "connected", ...(eventId ? { eventId } : {}) } as Viewer;
        else if (eventId) viewer = { kind: "event", eventId };
        else viewer = { kind: "member" };
      }
      // 未成年人的主页只对同场活动的人开放（D5）
      const age = AgeBand.safeParse(owner.ageBand);
      if (viewer.kind !== "owner" && owner.ageBand !== "adult" && !shared)
        throw new AppError("not_found", "没有这个主页");
      const published = await service.published(owner.id);
      if (!published) throw new AppError("not_found", "这位还没有发布画像");
      return c.json({
        profile: filterProfile(published, viewer, {
          ownerAgeBand: age.success ? age.data : "unknown",
          sharedEvent: shared,
        }),
        viewer: viewer.kind,
      });
    });
  };

  return { register, service, tools: createProfileTools(db, service) };
}
