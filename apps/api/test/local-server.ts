/**
 * 本机联调服务：测试登录，不需要 Logto。
 *
 *   pnpm --filter @jiaoji/api dev:local        # API 在 127.0.0.1:4000
 *   pnpm --filter @jiaoji/web dev              # 页面在 http://localhost:3000
 *
 * 两种模式：
 * - 默认：内存数据库，不需要 Docker，重启后数据清空；没有 AI 对话，只有固定示例的起草。
 * - 设了 DATABASE_URL：连真实的 Postgres；再配上 REDIS_URL 和 LIBRECHAT_* 就带上 AI 对话运行时
 *   （办活动、画像、找人的对话都走 LibreChat），见 infra/librechat/README.md。
 *
 * 测试登录只要填一个名字，任何人都能冒充任何人，所以只监听本机，并且不在 src/ 里。
 */
import { randomUUID } from "node:crypto";
import { serve } from "@hono/node-server";
import { conversations, messages } from "@jiaoji/agent/db";
import { createDb } from "@jiaoji/db";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { createAgentRuntime } from "@jiaoji/agent";
import { createAssistantModule, createAssistantService } from "@jiaoji/assistant";
import { createApp } from "@jiaoji/server";
import type { ApiModule } from "@jiaoji/server";
import { createIdentityModule } from "@jiaoji/identity/auth";
import { createDbMatchData } from "./support/local/match-data";
import { createActivityApi, createActivityModule } from "./support/local/activity";
import { createContactApi } from "@jiaoji/contact/public";
import { createPublicationReader } from "@jiaoji/profile/public";
import { createOnboardingModule } from "@jiaoji/onboarding";
import { createOnboarding } from "@jiaoji/onboarding/public";
import { createRosterModule } from "@jiaoji/roster";
import { createRosterApi } from "@jiaoji/roster/public";
import { createRosterService } from "@jiaoji/roster/service";
import { memoryRateLimiter } from "@jiaoji/service-kit";
import { createReports } from "../src/reports";
import { createFileServiceApp } from "@jiaoji/file/main";
import { FILE_INTERNAL } from "@jiaoji/schema";
import { internalClient } from "@jiaoji/service-kit";
import { createMatchRuntime } from "@jiaoji/match/runtime";
import { createContactModule } from "./support/local/contacts";
import { createMeModule } from "./support/local/me";
import { createProfileApi, createProfileModule } from "./support/local/profile";
import {
  createMaterialAgentTools,
  createMaterialModule,
  createMaterialRuntime,
} from "@jiaoji/material";
import { createIdentityApi } from "@jiaoji/identity/account/public";
import { createMaterialApi } from "@jiaoji/material/public";
import { startMaterialWorker } from "../../worker/src/materials";
import { REGISTRATION_VERSIONS } from "@jiaoji/schema";
import { createEventApi, createEventModule, localSignups } from "./support/local/events";
import { createDrafterFromEnv } from "@jiaoji/event";
import { createMemoryObjectStore, createObjectStoreFromEnv } from "@jiaoji/server";
import type { EventDrafter } from "@jiaoji/event/draft";
import { createScriptedAgent } from "./scripted-agent";

if (process.env.NODE_ENV === "production") throw new Error("测试登录服务不能用于生产环境");

const port = Number(process.env.API_PORT ?? 4000);
const origin = new URL(process.env.AUTH_PUBLIC_ORIGIN ?? "http://localhost:3000").origin;
const real = Boolean(process.env.DATABASE_URL);
const db = real ? createDb().db : ((await createTestDb()).db as unknown as Db);

const testLogin = {
  async start(returnTo: string) {
    return {
      flow: { returnTo, state: "local", nonce: "local", verifier: "local" },
      url: new URL("/api/dev/login", origin),
    };
  },
  async finish(search: string) {
    const name = new URLSearchParams(search).get("as")?.trim() || "测试用户";
    return [{ provider: "phone", subject: `local:${name}` }];
  },
};

const identity = createIdentityModule(
  db,
  {
    issuer: new URL("http://localhost/oidc"),
    callback: new URL("/api/auth/callback", origin),
    clientId: "local",
    clientSecret: "local",
    identityKey: "local-development-only-identity-key",
    secure: origin.startsWith("https://"),
    activateWechat: false,
    wechatTargets: { mp: "wechat", open: "wechat-web" },
    versions: { ...REGISTRATION_VERSIONS, match: "local" },
    registerPage: "/register",
  },
  testLogin,
);

const testLoginPage: ApiModule = (api) => {
  api.get("/dev/login", (c) =>
    c.html(`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
      <meta name="viewport" content="width=device-width,initial-scale=1"><title>测试登录</title>
      <main style="font:16px system-ui;max-width:360px;margin:15vh auto;padding:0 20px">
      <h1>测试登录</h1><p>只在本机联调时使用。同一个名字就是同一个账号。</p>
      <form action="/api/auth/callback">
        <input name="as" required maxlength="20" placeholder="例如：主办方小李" style="width:100%;padding:12px;font:inherit;box-sizing:border-box">
        <button style="margin-top:12px;padding:12px 20px;font:inherit">登录</button>
      </form></main></html>`),
  );
};

/** 没配模型密钥时返回一份固定的示例，只为能点通界面 */
const sampleDrafter: EventDrafter = async (idea) => ({
  title: "示例活动草稿",
  subtitle: "这是本机联调的固定内容，不是 AI 写的",
  keywords: ["示例", "联调"],
  description: `你输入的是：${idea.slice(0, 100)}。配置模型密钥后，这里会是 AI 起草的活动简介。`,
  audience: "示例人群",
  kind: "custom",
});

const events = createEventModule(db, identity.authenticate, origin, {
  drafter: createDrafterFromEnv() ?? sampleDrafter,
  // 本机联调有 S3 配置就用 S3，没有就放内存里（重启就没了，和内存数据库一样）
  objects: createObjectStoreFromEnv() ?? createMemoryObjectStore(),
});
identity.onInvite((userId, code) => events.service.join(userId, code));
// 个人主页：联系方式在库里是密文，本机联调用一把固定的开发密钥
const contactKey =
  process.env.CONTACT_ENCRYPTION_KEY ?? "local-development-only-contact-key-0123456789";
const me = createMeModule(db, identity.authenticate, origin, { contactKey });
// 画像：事实、草稿、确认、发布和访谈工具；镜头跟着用户加入的第一场活动走
// 内存数据库只有一条连接：镜头查活动是在事务里再查一次库，会自己等自己，所以内存模式不接活动镜头（用默认镜头）
const profile = createProfileModule(
  db,
  identity.authenticate,
  origin,
  real
    ? {
        defaultEvent: async (userId) => (await events.service.currentEventId(userId)) ?? null,
        eventContext: (eventId) => events.service.context(eventId),
      }
    : {},
);

// 材料（文件解析、外链）：配了 MATERIAL_PARSER_URL 才开；worker 在本进程里一起跑
const materials =
  real && process.env.MATERIAL_PARSER_URL
    ? createMaterialRuntime(db, process.env, undefined, createIdentityApi(db))
    : undefined;
const materialTools = materials
  ? createMaterialAgentTools(createMaterialApi(db, { service: materials.service }))
  : [];
if (materials) {
  startMaterialWorker(process.env);
}

/**
 * 模拟“办活动”对话，没有 LibreChat 也能看右栏预览：
 *   POST /api/dev/event-chat                      新建对话，返回 { id }
 *   POST /api/dev/event-chat/:id/say   {text}     模拟主办方说了一句话
 *   POST /api/dev/event-chat/:id/tool  {name,input} 模拟 AI 调用 event_get_draft / event_propose
 */
const eventChat: ApiModule = (api) => {
  const who = async (request: Request) => {
    const userId = await identity.authenticate(request);
    if (!userId) throw new Error("请先登录");
    return userId;
  };
  api.post("/dev/event-chat", async (c) => {
    const userId = await who(c.req.raw);
    const id = randomUUID();
    await db.insert(conversations).values({ id, userId, module: "event" });
    return c.json({ id });
  });
  api.post("/dev/event-chat/:id/say", async (c) => {
    const userId = await who(c.req.raw);
    const id = c.req.param("id");
    const { text } = (await c.req.json()) as { text: string };
    const rows = await db.select().from(messages).where(eq(messages.conversationId, id));
    await db
      .insert(messages)
      .values({ conversationId: id, seq: rows.length + 1, role: "user", content: text });
    return c.json({ ok: true, userId });
  });
  api.post("/dev/event-chat/:id/tool", async (c) => {
    const userId = await who(c.req.raw);
    const { name, input } = (await c.req.json()) as { name: string; input: unknown };
    const tool = events.tools.find((entry) => entry.definition.name === name);
    if (!tool) return c.json({ error: "没有这个工具" }, 404);
    try {
      return c.json(await tool.run({ userId, conversationId: c.req.param("id"), turn: 1 }, input));
    } catch (error) {
      return c.json({ error: String(error) }, 400);
    }
  });
};

/**
 * 模拟“画像访谈”，没有 LibreChat 也能走通 草稿 → 发布 → 分享页（只在内存数据库模式开）：
 *   POST /api/dev/profile-chat                    新建画像对话，返回 { id }
 *   POST /api/dev/profile-chat/:id/say  {text}    模拟本人说了一句话（工具的 quote 要能在这里找到）
 *   POST /api/dev/profile-chat/:id/tool {name,input}  模拟 AI 调用 profile_* 工具，返回工具结果和发出的界面指令
 */
const profileChat: ApiModule = (api) => {
  const who = async (request: Request) => {
    const userId = await identity.authenticate(request);
    if (!userId) throw new Error("请先登录");
    return userId;
  };
  api.post("/dev/profile-chat", async (c) => {
    const userId = await who(c.req.raw);
    const id = randomUUID();
    await db.insert(conversations).values({ id, userId, module: "profile" });
    return c.json({ id });
  });
  api.post("/dev/profile-chat/:id/say", async (c) => {
    await who(c.req.raw);
    const id = c.req.param("id");
    const { text } = (await c.req.json()) as { text: string };
    const rows = await db.select().from(messages).where(eq(messages.conversationId, id));
    await db
      .insert(messages)
      .values({ conversationId: id, seq: rows.length + 1, role: "user", content: text });
    return c.json({ ok: true });
  });
  api.post("/dev/profile-chat/:id/tool", async (c) => {
    const userId = await who(c.req.raw);
    const { name, input } = (await c.req.json()) as { name: string; input: unknown };
    const tool = profile.tools.find((entry) => entry.definition.name === name);
    if (!tool) return c.json({ error: "没有这个工具" }, 404);
    const emitted: Array<{ tool: string; args: unknown }> = [];
    const ctx = {
      emitUi: async (directive: { tool: string; args: unknown }) => {
        emitted.push({ tool: directive.tool, args: directive.args });
        return randomUUID();
      },
    };
    try {
      const result = await tool.run(
        { userId, conversationId: c.req.param("id"), turn: 1 },
        input,
        ctx as never,
      );
      return c.json({ result, emitted });
    } catch (error) {
      return c.json({ error: String(error) }, 400);
    }
  });
};

/** 真实模式下带上 AI 对话运行时：对话、实时流和 MCP 网关；没配齐就只开活动接口 */
// 推荐：配了 DEEPSEEK_API_KEY 才开通；成员读库里已发布的画像，设了 MATCH_SEED_FILE 则改用虚构成员的 JSON
const match = real
  ? await createMatchRuntime(process.env, identity.authenticate, {
      ...(process.env.MATCH_SEED_FILE ? {} : { data: createDbMatchData(db) }),
      resolveEvent: async (owner) => (await events.service.matchEventId(owner.userId)) ?? undefined,
      eventContext: (eventId) => events.service.context(eventId),
    })
  : undefined;
const agentTools = [...events.tools, ...profile.tools, ...materialTools, ...(match?.tools ?? [])];
const profileApi = createProfileApi(db);
const assistants = createAssistantService(db, {
  signups: localSignups(db),
  tools: agentTools,
  profiles: profileApi,
  activities: createActivityApi(db),
});
const agent = real
  ? await createAgentRuntime(
      db,
      identity.authenticate,
      process.env,
      agentTools,
      assistants.api,
      undefined,
      profileApi,
    )
  : undefined;
if (real && !agent) console.warn("没有配齐 REDIS_URL 和 LIBRECHAT_*，AI 对话不可用，只开活动接口");

// 名单和统计：线上经内部接口调用的几个服务，这里在进程内直接接上
const identityApi = createIdentityApi(
  db,
  identity.authenticate,
  "local-development-only-identity-key",
);
const contactApi = createContactApi(db, contactKey, {
  identity: identityApi,
  signups: localSignups(db),
  events: createEventApi(db),
});
const onboarding = createOnboarding(db);
const publications = createPublicationReader(db);
const roster = createRosterService(db, {
  events: createEventApi(db),
  signups: localSignups(db),
  identity: identityApi,
  onboarding: {
    onboarding: ({ user_id }) => onboarding.get(user_id),
    saveOnboarding: ({ user_id, data }) => onboarding.save(user_id, data, new Date()),
  },
  attempts: memoryRateLimiter({ limit: 10, windowMs: 3600_000 }),
});
const reports = createReports(identity.authenticate, origin, {
  signups: localSignups(db),
  identity: identityApi,
  contacts: contactApi,
  profiles: {
    publishedUserIds: ({ ids }: { ids: string[] }) => publications.publicationList(ids),
  } as never,
  activities: createActivityApi(db),
  rosters: createRosterApi(db, { events: createEventApi(db), signups: localSignups(db) }),
});

// 附件：没有对象存储和病毒扫描，字节放内存，上传下载地址指回本服务
const stored = new Map<string, Buffer>();
const storageUrl = (key: string) => `${origin}/api/dev/storage?key=${encodeURIComponent(key)}`;
const devStorage: ApiModule = (api) => {
  api.post("/dev/storage", async (c) => {
    const { file } = await c.req.parseBody();
    if (!(file instanceof File)) return c.body(null, 400);
    stored.set(c.req.query("key")!, Buffer.from(await file.arrayBuffer()));
    return c.body(null, 204);
  });
  api.get("/dev/storage", (c) => {
    const bytes = stored.get(c.req.query("key") ?? "");
    if (!bytes) return c.body(null, 404);
    c.header("Content-Disposition", "attachment");
    return c.body(new Uint8Array(bytes));
  });
};
const internalToken = "local-development-only-internal-token";
const fileApp = createFileServiceApp({
  db,
  storage: {
    signUpload: async (key) => ({ url: storageUrl(key), fields: {} }),
    size: async (key) => stored.get(key)?.length ?? null,
    read: async (key) => stored.get(key)!,
    saveVerified: async (key, bytes) => void stored.set(key, Buffer.from(bytes)),
    signDownload: async (key) => storageUrl(key),
    delete: async (key) => void stored.delete(key),
  },
  scan: async () => {},
  identityUrl: "http://identity.local",
  token: internalToken,
});
const files = internalClient("file", FILE_INTERNAL, {
  url: "http://file.local",
  token: internalToken,
  fetch: (async (input, init) => fileApp.request(String(input), init)) as typeof fetch,
});

const { app } = createApp([
  devStorage,
  identity.register,
  createActivityModule(db, identity.authenticate, origin, { files }).register,
  createRosterModule(roster, identity.authenticate, origin).register,
  reports.register,
  testLoginPage,
  events.register,
  me.register,
  createOnboardingModule(db, identity.authenticate, origin).register,
  createContactModule(db, identity.authenticate, origin, contactKey),
  profile.register,
  ...(materials
    ? [
        createMaterialModule(materials.service, async (request) => {
          const userId = await identity.authenticate(request);
          return userId ? { userId } : null;
        }),
      ]
    : []),
  ...(real
    ? []
    : [eventChat, profileChat, createScriptedAgent(db, identity.authenticate, profile.tools)]),
  ...(agent ? [agent.register] : []),
  ...(match ? [match.register] : []),
  createAssistantModule(assistants, identity.authenticate, origin),
]);
if (agent) app.route("/mcp", agent.gateway);
/**
 * LibreChat 在 Docker 里，要从容器连回宿主机的 MCP 网关，所以网关单独监听 0.0.0.0。
 * 测试登录所在的主服务仍然只听 127.0.0.1，不会暴露到局域网；这个端口只有 /mcp，并且要服务密钥。
 */
if (agent) {
  const mcpOnly = new Hono();
  mcpOnly.route("/mcp", agent.gateway);
  const mcpPort = Number(process.env.MCP_PORT ?? 4010);
  const mcpHost = process.env.MCP_HOST ?? "0.0.0.0";
  serve({ fetch: mcpOnly.fetch, port: mcpPort, hostname: mcpHost }, (info) => {
    console.info(`MCP 网关（给 LibreChat 用）：${mcpHost}:${info.port}`);
  });
}

serve({ fetch: app.fetch, port, hostname: "127.0.0.1" }, (info) => {
  console.info(
    `本机联调 API（${real ? "真实 Postgres" : "内存数据库"}${agent ? " + AI 对话" : ""}）：http://127.0.0.1:${info.port}，页面来源 ${origin}`,
  );
});
