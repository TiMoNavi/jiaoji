/**
 * 本机联调服务：内存数据库 + 测试登录，不需要 Docker 和 Logto。
 *
 *   pnpm --filter @jiaoji/api dev:local        # API 在 127.0.0.1:4000
 *   pnpm --filter @jiaoji/web dev              # 页面在 http://localhost:3000
 *
 * 测试登录只要填一个名字，任何人都能冒充任何人，所以只监听本机，并且不在 src/ 里。
 * 重启后数据清空。
 */
import { serve } from "@hono/node-server";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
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
const { app } = createApp([identity.register, testLoginPage, events.register]);

serve({ fetch: app.fetch, port, hostname: "127.0.0.1" }, (info) => {
  console.info(`本机联调 API：http://127.0.0.1:${info.port}，页面来源 ${origin}`);
});
