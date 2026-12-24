/**
 * 活动单独部署：event 在只能访问活动表的数据库角色下跑；认人和名片问 identity，
 * 发布状态问 profile，别的模块经内部接口问它成员关系。
 */
import { randomUUID } from "node:crypto";
import { users } from "@jiaoji/identity/db";
import { type Db } from "@jiaoji/db";
import { EVENT_ROLE, roleStatements } from "@jiaoji/db/roles";
import { createTestDb } from "@jiaoji/db/testing";
import {
  ACTIVITY_TOOLS,
  EVENT_INTERNAL,
  IDENTITY_INTERNAL,
  TOOL_INTERNAL,
  toMcpToolName,
} from "@jiaoji/schema";
import { internalClient, internalHandler } from "@jiaoji/service-kit";
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createIdentityApi } from "@jiaoji/identity/account/public";
import { createEventServiceApp } from "@jiaoji/event/main";

const token = "e".repeat(32);
const origin = "http://web.test";

describe("活动服务单独部署", () => {
  let core: Awaited<ReturnType<typeof createTestDb>>;
  let own: Awaited<ReturnType<typeof createTestDb>>;
  let app: ReturnType<typeof createEventServiceApp>;
  const alice = randomUUID();
  const bob = randomUUID();

  beforeAll(async () => {
    core = await createTestDb();
    own = await createTestDb();
    for (const target of [core, own]) {
      await (target.db as unknown as Db).insert(users).values([
        { id: alice, displayName: "甲", handle: "alice", ageBand: "adult" },
        { id: bob, displayName: "乙", handle: "bob", ageBand: "adult" },
      ]);
    }
    for (const statement of roleStatements) await own.pg.exec(statement);
    await own.pg.exec(`SET ROLE ${EVENT_ROLE}`);

    const peers = new Hono();
    const identity = internalHandler(
      IDENTITY_INTERNAL,
      createIdentityApi(core.db as unknown as Db, async (request) => request.headers.get("Cookie")),
      token,
    );
    peers.post("/internal/identity/:method", (c) => identity(c.req.param("method"), c.req.raw));
    app = createEventServiceApp({
      db: own.db as unknown as Db,
      origin,
      identityUrl: "http://identity",
      agentUrl: "http://agent",
      // 画像服务没接：名单照常返回，只是不标“有画像”
      profileUrl: "http://profile",
      token,
      fetch: (async (input, init) => peers.request(String(input), init)) as typeof fetch,
    });
  }, 90_000);

  afterAll(async () => {
    await core?.pg.close();
    await own?.pg.close();
  });

  const through = (async (input, init) => app.request(String(input), init)) as typeof fetch;
  const at = { url: "http://event", token, fetch: through };
  const as = (userId: string, path: string, method = "GET", body?: unknown) =>
    app.request(path, {
      method,
      headers: { Cookie: userId, Origin: origin, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });

  it("受限账号下建活动、发布、加入；别的服务经内部接口问成员关系", async () => {
    const created = await as(alice, "/api/events", "POST", {
      title: "读书会",
      description: "周末读书",
      starts_at: new Date(Date.now() + 3600_000).toISOString(),
      ends_at: new Date(Date.now() + 7200_000).toISOString(),
      location: "一楼",
      organizer_name: "甲",
    });
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };
    const published = await as(alice, `/api/events/${id}/publish`, "POST");
    const { code } = (await published.json()) as { code: string };

    const events = internalClient("event", EVENT_INTERNAL, at);
    expect(await events.join({ user_id: bob, code })).toEqual({ state: "active" });
    expect(await events.sharedEvent({ a: alice, b: bob })).toEqual({ event_id: id });
    expect((await events.activeMembers({ event_id: id })).ids.sort()).toEqual([alice, bob].sort());
    expect(await events.currentEvent({ user_id: bob })).toEqual({ event_id: id });
    expect((await as(alice, `/api/events/${id}/members`)).status).toBe(200);
    await expect(own.pg.query("select * from identity.users")).rejects.toThrow(/permission denied/);
  });

  it("AI 工具经内部接口提供给 agent", async () => {
    const { tools } = await internalClient("tools", TOOL_INTERNAL, at).list({});
    expect(tools.map((tool) => tool.definition.name).sort()).toEqual(
      [
        ...ACTIVITY_TOOLS.map((tool) => toMcpToolName(tool.name)),
        "event_get_draft",
        "event_propose",
      ].sort(),
    );
  });
});
