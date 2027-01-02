/**
 * 活动和报名各自单独部署：两个服务各用只能访问自己表的数据库角色；认人和名片问 identity，
 * 彼此经内部接口问成员关系和活动状态。
 */
import { randomUUID } from "node:crypto";
import { users } from "@jiaoji/identity/db";
import { type Db } from "@jiaoji/db";
import { EVENT_ROLE, SIGNUP_ROLE, roleStatements } from "@jiaoji/db/roles";
import { createTestDb } from "@jiaoji/db/testing";
import { createRosterApi } from "@jiaoji/roster/public";
import { IDENTITY_INTERNAL, ROSTER_INTERNAL, SIGNUP_INTERNAL, TOOL_INTERNAL } from "@jiaoji/schema";
import { internalClient, internalHandler } from "@jiaoji/service-kit";
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createIdentityApi } from "@jiaoji/identity/account/public";
import { createEventServiceApp } from "@jiaoji/event/main";
import { createSignupServiceApp } from "@jiaoji/signup/main";

const token = "e".repeat(32);
const origin = "http://web.test";

let core: Awaited<ReturnType<typeof createTestDb>>;
let own: Awaited<ReturnType<typeof createTestDb>>;
let signupDb: Awaited<ReturnType<typeof createTestDb>>;
let app: ReturnType<typeof createEventServiceApp>;
let signup: ReturnType<typeof createSignupServiceApp>;
const alice = randomUUID();
const bob = randomUUID();

async function prepareServices() {
  core = await createTestDb();
  own = await createTestDb();
  signupDb = await createTestDb();
  for (const target of [core, own, signupDb]) {
    await (target.db as unknown as Db).insert(users).values([
      { id: alice, displayName: "甲", handle: "alice" },
      { id: bob, displayName: "乙", handle: "bob" },
    ]);
  }
  for (const statement of roleStatements) await own.pg.exec(statement);
  await own.pg.exec(`SET ROLE ${EVENT_ROLE}`);
  for (const statement of roleStatements) await signupDb.pg.exec(statement);
  await signupDb.pg.exec(`SET ROLE ${SIGNUP_ROLE}`);

  connectServices();
}
function servicePeers() {
  const peers = new Hono();
  const rosters = internalHandler(
    ROSTER_INTERNAL,
    createRosterApi(core.db as unknown as Db),
    token,
  );
  peers.post("/internal/roster/:method", (c) => rosters(c.req.param("method"), c.req.raw));
  const identity = internalHandler(
    IDENTITY_INTERNAL,
    createIdentityApi(core.db as unknown as Db, async (request) => request.headers.get("Cookie")),
    token,
  );
  peers.post("/internal/identity/:method", (c) => identity(c.req.param("method"), c.req.raw));
  return peers;
}

function connectServices() {
  const peers = servicePeers();
  // 两个服务互相调用：按主机名把请求送到对应的那个
  const network = (async (input, init) => {
    const { hostname } = new URL(String(input));
    const target = hostname === "event" ? app : hostname === "signup" ? signup : peers;
    return target.request(String(input), init);
  }) as typeof fetch;
  const common = {
    origin,
    identityUrl: "http://identity",
    // 画像服务没接：名单照常返回，只是不标“有画像”
    profileUrl: "http://profile",
    token,
    fetch: network,
  };
  app = createEventServiceApp({
    ...common,
    db: own.db as unknown as Db,
    agentUrl: "http://agent",
    signupUrl: "http://signup",
    rosterUrl: "http://roster",
    activityUrl: "http://activity",
  });
  signup = createSignupServiceApp({
    ...common,
    db: signupDb.db as unknown as Db,
    eventUrl: "http://event",
    rosterUrl: "http://roster",
  });
}

const through = (async (input, init) => app.request(String(input), init)) as typeof fetch;
const at = { url: "http://event", token, fetch: through };
const signups = internalClient("signup", SIGNUP_INTERNAL, {
  url: "http://signup",
  token,
  fetch: (async (input, init) => signup.request(String(input), init)) as typeof fetch,
});
const as = (userId: string, path: string, method = "GET", body?: unknown, target = app) =>
  target.request(path, {
    method,
    headers: { Cookie: userId, Origin: origin, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });

async function verifyIsolatedMembership() {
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

  expect(await signups.join({ user_id: bob, code })).toEqual({ state: "active" });
  expect(await signups.sharedEvent({ a: alice, b: bob })).toEqual({ event_id: id });
  expect((await signups.activeMembers({ event_id: id })).ids.sort()).toEqual([alice, bob].sort());
  expect(await signups.currentEvent({ user_id: bob })).toEqual({ event_id: id });
  expect((await as(alice, `/api/events/${id}/members`, "GET", undefined, signup)).status).toBe(200);
  // 人数来自报名服务
  const mine = (await (await as(alice, `/api/events/${id}`)).json()) as { member_count: number };
  expect(mine.member_count).toBe(1);
  await expect(own.pg.query("select * from signup.event_members")).rejects.toThrow(
    /permission denied/,
  );
  await expect(signupDb.pg.query("select * from event.events")).rejects.toThrow(
    /permission denied/,
  );
  await expect(own.pg.query("select * from identity.users")).rejects.toThrow(/permission denied/);
}

async function verifyEventTools() {
  const { tools } = await internalClient("tools", TOOL_INTERNAL, at).list({});
  expect(tools.map((tool) => tool.definition.name).sort()).toEqual(
    ["event_get_draft", "event_propose"].sort(),
  );
}

describe("活动和报名服务单独部署", () => {
  beforeAll(prepareServices, 90_000);
  afterAll(async () => {
    await core?.pg.close();
    await own?.pg.close();
    await signupDb?.pg.close();
  });
  it("受限账号下建活动、发布、报名；两个服务经内部接口互相问", verifyIsolatedMembership);

  it("AI 工具经内部接口提供给 agent", verifyEventTools);
});
