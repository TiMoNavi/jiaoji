import { enabledServices, type ServiceName } from "./services";
import { runLoop } from "@jiaoji/service-kit";
import { Redis } from "ioredis";
import { createErasureConsumers } from "./erasure";
import { createDb } from "@jiaoji/db";
import { serve } from "@hono/node-server";
import { AgeBand } from "@jiaoji/schema";
import { createIdentityReader } from "./account/public";
import { createApp } from "./app";
import { createInterviewAvatar } from "./me/interview-avatar";
import { createAgentRuntime } from "./agent";
import { createIdentityModuleFromEnv } from "./auth";
import { createDrafterFromEnv, createEventModule } from "./events";
import { createObjectStoreFromEnv } from "./storage";
import { createMeModule } from "./me";
import { createProfileModule } from "./profile";
import { createContactModule } from "./contacts";
import { createDbMatchData } from "./match/db-data";
import { createMatchRuntime } from "./match/runtime";
import { createMaterialAgentTools, createMaterialModule, createMaterialRuntime } from "./materials";
import type { AgentTool } from "./mcp/gateway";

const port = Number(process.env.API_PORT ?? 4000);
const db = process.env.DATABASE_URL ? createDb().db : undefined;
const identity = createIdentityModuleFromEnv();
const materials = db && process.env.MATERIAL_PARSER_URL ? createMaterialRuntime(db) : undefined;
const materialOwner = async (userId: string) => {
  const card = db ? await createIdentityReader(db).card(userId) : null;
  const ageBand = AgeBand.safeParse(card?.ageBand);
  return { userId, ageBand: ageBand.success ? ageBand.data : undefined };
};

// 每个模块自己提供工具清单，这里只做汇总。
const tools: AgentTool[] = [];
if (db && materials) tools.push(...createMaterialAgentTools(db, materials.service));
const objects = createObjectStoreFromEnv();
const events =
  db && identity && process.env.AUTH_PUBLIC_ORIGIN
    ? createEventModule(db, identity.authenticate, new URL(process.env.AUTH_PUBLIC_ORIGIN).origin, {
        drafter: createDrafterFromEnv(),
        // 广场图片放对象存储（和材料模块共用 S3_* 配置）；没配就没有图片功能，文字帖不受影响
        objects,
      })
    : undefined;
if (events) {
  tools.push(...events.tools);
  identity?.onInvite((userId, code) => events.service.join(userId, code));
}
const me =
  db && identity && process.env.AUTH_PUBLIC_ORIGIN && process.env.CONTACT_ENCRYPTION_KEY
    ? createMeModule(db, identity.authenticate, new URL(process.env.AUTH_PUBLIC_ORIGIN).origin, {
        contactKey: process.env.CONTACT_ENCRYPTION_KEY,
      })
    : undefined;
if (db && identity && !me) console.warn("没有配置 CONTACT_ENCRYPTION_KEY，个人主页接口未开启");
const avatar =
  db && materials && me && identity && process.env.AUTH_PUBLIC_ORIGIN
    ? createInterviewAvatar(
        db,
        identity.authenticate,
        new URL(process.env.AUTH_PUBLIC_ORIGIN).origin,
        async (userId, id) => materials.service.avatarImage(await materialOwner(userId), id),
        me.setAvatar,
      )
    : undefined;
if (avatar) tools.push(avatar.tool);
// 画像：事实、草稿、确认、发布，以及画像访谈用的 profile.* / ui.* 工具
const profile =
  db && identity && process.env.AUTH_PUBLIC_ORIGIN
    ? createProfileModule(
        db,
        identity.authenticate,
        new URL(process.env.AUTH_PUBLIC_ORIGIN).origin,
        {
          defaultEvent: async (userId) => (await events?.service.currentEventId(userId)) ?? null,
          eventContext: async (eventId) => (await events?.service.context(eventId)) ?? null,
        },
      )
    : undefined;
if (profile) tools.push(...profile.tools);
const contacts =
  db && identity && process.env.AUTH_PUBLIC_ORIGIN && process.env.CONTACT_ENCRYPTION_KEY
    ? createContactModule(
        db,
        identity.authenticate,
        new URL(process.env.AUTH_PUBLIC_ORIGIN).origin,
        process.env.CONTACT_ENCRYPTION_KEY,
      )
    : undefined;
// 推荐：需要 DEEPSEEK_API_KEY；成员数据读库里已发布的画像（createDbMatchData，经 policy 裁剪）。
// 本地联调可以设 MATCH_SEED_FILE 改用虚构成员的 JSON（生产环境不允许）。
const match = await createMatchRuntime(process.env, identity?.authenticate, {
  ...(db && !process.env.MATCH_SEED_FILE ? { data: createDbMatchData(db) } : {}),
  resolveEvent: async (owner) => (await events?.service.matchEventId(owner.userId)) ?? undefined,
  eventContext: async (eventId) => (await events?.service.context(eventId)) ?? null,
});
if (match) tools.push(...match.tools);
const agent = db
  ? await createAgentRuntime(db, identity?.authenticate, process.env, tools)
  : undefined;
// SERVICES 决定这个进程对外开放哪些模块的接口；没设就是全部。
const enabled = enabledServices(process.env.SERVICES);
const when = <T>(service: ServiceName, value: T): T[] => (enabled(service) ? [value] : []);

const { app } = createApp([
  ...(identity ? when("identity", identity.register) : []),
  ...(events ? when("event", events.register) : []),
  ...(me ? when("me", me.register) : []),
  ...(avatar ? when("me", avatar.register) : []),
  ...(profile ? when("profile", profile.register) : []),
  ...(contacts ? when("contact", contacts) : []),
  ...(agent ? when("agent", agent.register) : []),
  ...(match ? when("match", match.register) : []),
  ...(materials && identity && enabled("material")
    ? [
        createMaterialModule(materials.service, async (request) => {
          const userId = await identity.authenticate(request);
          return userId ? materialOwner(userId) : null;
        }),
      ]
    : []),
]);
if (agent && enabled("agent")) app.route("/mcp", agent.gateway);
serve({ fetch: app.fetch, port, hostname: process.env.API_HOST ?? "127.0.0.1" }, (info) => {
  console.info(`api 已启动：http://localhost:${info.port}`);
});

// 注销删除。删了就找不回来，所以要显式打开；worker 那边同时要开事件投递。
if (process.env.EVENT_CONSUMERS_ENABLED === "1") {
  if (!db || !process.env.REDIS_URL) throw new Error("事件消费需要 DATABASE_URL 和 REDIS_URL");
  const redis = new Redis(process.env.REDIS_URL);
  const consumers = createErasureConsumers({
    db,
    redis,
    materials: materials?.storage ?? null,
    objects: objects ?? null,
    enabled,
  });
  for (const consumer of consumers) {
    await consumer.ensureGroup();
    runLoop("注销删除", () => consumer.poll(), 2_000);
  }
}
