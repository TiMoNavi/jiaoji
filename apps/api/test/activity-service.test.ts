/**
 * 活动板块单独部署：只连自己的表（受限账号），身份和名单经内部接口问 event，认人问 identity。
 */
import { createActivityServiceApp } from "@jiaoji/activity/main";
import { type Db } from "@jiaoji/db";
import { ACTIVITY_ROLE, roleStatements } from "@jiaoji/db/roles";
import { createTestDb } from "@jiaoji/db/testing";
import { events } from "@jiaoji/event/db";
import { eventMembers } from "@jiaoji/signup/db";
import { createIdentityApi } from "@jiaoji/identity/account/public";
import { users } from "@jiaoji/identity/db";
import {
  ACTIVITY_INTERNAL,
  ACTIVITY_TOOLS,
  EMPTY_EVENT_INFO,
  EVENT_INTERNAL,
  SIGNUP_INTERNAL,
  IDENTITY_INTERNAL,
  TOOL_INTERNAL,
  toMcpToolName,
} from "@jiaoji/schema";
import { internalClient, internalHandler } from "@jiaoji/service-kit";
import { Hono } from "hono";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createEventApi, createSignupApi } from "./support/local/events";

const token = "a".repeat(32);
const origin = "http://web.test";

describe("活动板块服务单独部署", () => {
  let core: Awaited<ReturnType<typeof createTestDb>>;
  let own: Awaited<ReturnType<typeof createTestDb>>;
  let app: ReturnType<typeof createActivityServiceApp>;
  const host = randomUUID();
  const ming = randomUUID();
  const outsider = randomUUID();
  let eventId: string;

  beforeAll(async () => {
    core = await createTestDb();
    own = await createTestDb();
    const db = core.db as unknown as Db;
    await db.insert(users).values(
      [host, ming, outsider].map((id, i) => ({
        id,
        displayName: `人${i}`,
        handle: `p${id.slice(0, 8)}`,
      })),
    );
    const [event] = await db
      .insert(events)
      .values({ info: { ...EMPTY_EVENT_INFO, title: "场" }, status: "published", createdBy: host })
      .returning();
    eventId = event!.id;
    await db.insert(eventMembers).values([
      { eventId, userId: host, role: "organizer", state: "active" },
      { eventId, userId: ming, state: "active" },
    ]);
    for (const statement of roleStatements) await own.pg.exec(statement);
    await own.pg.exec(`SET ROLE ${ACTIVITY_ROLE}`);

    const peers = new Hono();
    const identity = internalHandler(
      IDENTITY_INTERNAL,
      createIdentityApi(db, async (request) => request.headers.get("Cookie")),
      token,
    );
    peers.post("/internal/identity/:method", (c) => identity(c.req.param("method"), c.req.raw));
    const eventApi = internalHandler(EVENT_INTERNAL, createEventApi(db), token);
    peers.post("/internal/event/:method", (c) => eventApi(c.req.param("method"), c.req.raw));
    const signupApi = internalHandler(SIGNUP_INTERNAL, createSignupApi(db), token);
    peers.post("/internal/signup/:method", (c) => signupApi(c.req.param("method"), c.req.raw));
    app = createActivityServiceApp({
      db: own.db as unknown as Db,
      origin,
      identityUrl: "http://identity",
      eventUrl: "http://event",
      profileUrl: "http://profile",
      signupUrl: "http://signup",
      token,
      fetch: (async (input, init) => peers.request(String(input), init)) as typeof fetch,
    });
  }, 90_000);

  afterAll(async () => {
    await core?.pg.close();
    await own?.pg.close();
  });

  const at = {
    url: "http://activity",
    token,
    fetch: (async (input, init) => app.request(String(input), init)) as typeof fetch,
  };
  const as = (userId: string, path: string, method = "GET", body?: unknown) =>
    app.request(path, {
      method,
      headers: { Cookie: userId, Origin: origin, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });

  it("受限账号下开板块；别的服务经内部接口问范围；碰不到活动表", async () => {
    const base = `/api/events/${eventId}/activities`;
    expect((await as(ming, base, "POST", { kind: "team" })).status).toBe(403);
    expect((await as(host, base, "POST", { kind: "team" })).status).toBe(201);
    expect((await as(ming, base)).status).toBe(200);
    expect((await as(outsider, base)).status).toBe(404);
    const activity = internalClient("activity", ACTIVITY_INTERNAL, at);
    const free = await activity.pool({ event_id: eventId, scope: "no_team" });
    expect(free.ids!.sort()).toEqual([host, ming].sort());
    await expect(own.pg.query("select * from event.events")).rejects.toThrow(/permission denied/);
  });

  it("AI 工具经内部接口提供给 agent", async () => {
    const { tools } = await internalClient("tools", TOOL_INTERNAL, at).list({});
    expect(tools.map((tool) => tool.definition.name).sort()).toEqual(
      ACTIVITY_TOOLS.map((tool) => toMcpToolName(tool.name)).sort(),
    );
  });
});
