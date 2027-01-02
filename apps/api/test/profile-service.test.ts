/**
 * 画像单独部署：profile 在只能访问画像表的数据库角色下跑；认人、活动问 core，
 * 别的模块经内部接口读发布状态、存进场资料。
 */
import { randomUUID } from "node:crypto";
import { users } from "@jiaoji/identity/db";
import { type Db } from "@jiaoji/db";
import { PROFILE_ROLE, roleStatements } from "@jiaoji/db/roles";
import { createTestDb } from "@jiaoji/db/testing";
import {
  EVENT_INTERNAL,
  IDENTITY_INTERNAL,
  PROFILE_INTERNAL,
  SIGNUP_INTERNAL,
} from "@jiaoji/schema";
import { internalClient, internalHandler } from "@jiaoji/service-kit";
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createIdentityApi } from "@jiaoji/identity/account/public";
import { createEventApi, createSignupApi } from "./support/local/events";
import { createProfileServiceApp } from "@jiaoji/profile/main";

const token = "p".repeat(32);
const origin = "http://web.test";

describe("画像服务单独部署", () => {
  let core: Awaited<ReturnType<typeof createTestDb>>;
  let own: Awaited<ReturnType<typeof createTestDb>>;
  let app: ReturnType<typeof createProfileServiceApp>;
  const alice = randomUUID();

  beforeAll(async () => {
    core = await createTestDb();
    own = await createTestDb();
    for (const target of [core, own]) {
      await (target.db as unknown as Db)
        .insert(users)
        .values({ id: alice, displayName: "甲", handle: "alice" });
    }
    for (const statement of roleStatements) await own.pg.exec(statement);
    await own.pg.exec(`SET ROLE ${PROFILE_ROLE}`);

    const peers = new Hono();
    const coreDb = core.db as unknown as Db;
    const identity = internalHandler(
      IDENTITY_INTERNAL,
      createIdentityApi(coreDb, async (request) => request.headers.get("Cookie")),
      token,
    );
    const events = internalHandler(EVENT_INTERNAL, createEventApi(coreDb), token);
    peers.post("/internal/identity/:method", (c) => identity(c.req.param("method"), c.req.raw));
    peers.post("/internal/event/:method", (c) => events(c.req.param("method"), c.req.raw));
    const signups = internalHandler(SIGNUP_INTERNAL, createSignupApi(coreDb), token);
    peers.post("/internal/signup/:method", (c) => signups(c.req.param("method"), c.req.raw));
    app = createProfileServiceApp({
      db: own.db as unknown as Db,
      origin,
      identityUrl: "http://core",
      eventUrl: "http://core",
      signupUrl: "http://core",
      agentUrl: "http://core",
      contactUrl: "http://core",
      materialUrl: "http://core",
      token,
      fetch: (async (input, init) => peers.request(String(input), init)) as typeof fetch,
    });
  }, 90_000);

  afterAll(async () => {
    await core?.pg.close();
    await own?.pg.close();
  });

  const api = () =>
    internalClient("profile", PROFILE_INTERNAL, {
      url: "http://profile",
      token,
      fetch: (async (input, init) => app.request(String(input), init)) as typeof fetch,
    });

  it("受限账号下打开草稿：名片来自 identity，账号表一行都读不到", async () => {
    const response = await app.request("/api/me/profile/draft", {
      headers: { Cookie: alice },
    });
    expect(response.status).toBe(200);
    const view = (await response.json()) as { profile: { owner: { displayName: string } } };
    expect(view.profile.owner.displayName).toBe("甲");
    await expect(own.pg.query("select * from identity.users")).rejects.toThrow(/permission denied/);
  });

  it("别的服务经内部接口读发布状态", async () => {
    const profiles = api();
    expect(await profiles.publishedUserIds({ ids: [alice] })).toEqual({ ids: [], public_ids: [] });
    expect(await profiles.publishedAt({ user_id: alice })).toEqual({
      at: null,
      public_page: false,
    });
    await profiles.unpublish({ user_id: alice });
  });
});
