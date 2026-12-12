/**
 * 本机联调服务：内存数据库 + 测试登录，不需要 Docker 和 Logto。
 *
 *   pnpm --filter @jiaoji/api dev:local        # API 在 127.0.0.1:4000
 *   pnpm --filter @jiaoji/web dev              # 页面在 http://localhost:3000
 *
 * 测试登录只要填一个名字，任何人都能冒充任何人，所以只监听本机，并且不在 src/ 里。
 * 重启后数据清空。
 */
import { randomUUID } from "node:crypto";
import { serve } from "@hono/node-server";
import { conversations, messages } from "@jiaoji/db";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { eq } from "drizzle-orm";
import { createApp } from "../src/app";
import type { ApiModule } from "../src/app";
import { createIdentityModule } from "../src/auth";
import { createDrafterFromEnv, createEventModule } from "../src/events";
import type { EventDrafter } from "../src/events/draft";

if (process.env.NODE_ENV === "production") throw new Error("测试登录服务不能用于生产环境");

const port = Number(process.env.API_PORT ?? 4000);
const origin = new URL(process.env.AUTH_PUBLIC_ORIGIN ?? "http://localhost:3000").origin;
const db = (await createTestDb()).db as unknown as Db;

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
    secure: false,
    activateWechat: false,
    wechatTargets: { mp: "wechat", open: "wechat-web" },
    versions: { terms: "local", privacy: "local", match: "local" },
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
});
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

const { app } = createApp([identity.register, testLoginPage, events.register, eventChat]);

serve({ fetch: app.fetch, port, hostname: "127.0.0.1" }, (info) => {
  console.info(`本机联调 API：http://127.0.0.1:${info.port}，页面来源 ${origin}`);
});
