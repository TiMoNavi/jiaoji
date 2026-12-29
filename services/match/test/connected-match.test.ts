import { createHash, randomUUID } from "node:crypto";
import { createTestDb } from "@jiaoji/db/testing";
import type { Db } from "@jiaoji/db";
import { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createMatchServiceApp, remoteSources } from "../src/main";
import { assembleMatch } from "../src/assembly";
import { happening, scenes } from "./fixtures/match-context";

const id = randomUUID(),
  user = randomUUID(),
  admission = randomUUID();
const origin = "https://sample.invalid";
const connection = {
  identityUrl: origin,
  eventUrl: origin,
  profileUrl: origin,
  contactUrl: origin,
  token: "fixture",
  callers: Object.fromEntries(
    ["agent", "api", "contact"].map((c) => [
      c,
      createHash("sha256")
        .update("fixture-" + c)
        .digest("hex"),
    ]),
  ),
};
const input = { event_id: id, user_id: user };
const event = { ...happening(scenes[0]!), id };
const gate = {
  id,
  title: event.title,
  status: "published",
  invite_code: null,
  join_policy: "direct",
  people_visibility: "members",
  registration_paused: false,
  join_deadline: null,
  capacity: null,
  ends_at: null,
  created_at: "2026-10-10T00:00:00.000Z",
};
let published = false;

const fetch: typeof globalThis.fetch = async (url) => {
  const path = new URL(String(url)).pathname;
  switch (path) {
    case "/internal/identity/authenticate":
      return Response.json({ user_id: user });
    case "/internal/identity/cards":
      return Response.json({
        cards: [
          { id: user, status: "active", displayName: "温荷", handle: null, avatarUpdatedAt: null },
        ],
      });
    case "/internal/event/context":
      return Response.json({ context: event });
    case "/internal/event/gates":
      return Response.json({ events: [gate] });
    case "/internal/signup/roster":
      return Response.json({ members: [{ id: user, admission_id: admission, role: "member" }] });
    case "/internal/activity/publicationTargets":
      return Response.json({ targets: [{ user_id: user, admission_id: admission }] });
    case "/internal/profile/publishedUserIds":
      return Response.json({ ids: published ? [user] : [], public_ids: [] });
    case "/internal/profile/matchEvidence":
      return Response.json({
        viewer_published: published,
        viewer_consented: false,
        viewer_pub_no: 1,
        people: [],
      });
    case "/internal/activity/cards":
      return Response.json({ event_id: id, as_of: new Date().toISOString(), items: [] });
    default:
      throw new Error("意料外的上游");
  }
};

const redisUrl = process.env.TEST_REDIS_URL;
let database: Awaited<ReturnType<typeof createTestDb>>;
let redis: Redis;
const chat = vi.fn(async () => {
  throw new Error("不允许发起模型调用");
});
let runtime: ReturnType<typeof assembleMatch>;
let server: ReturnType<typeof createMatchServiceApp>;
const headers = { Cookie: "fictional", Origin: origin, "Content-Type": "application/json" };
const endpoint = "/api/match/events/" + id;

describe.runIf(redisUrl)("实际路由、独立 Redis 和内存数据库", () => {
  connections();
  memberRoutes();
  serviceRoutes();
});

function connections() {
  beforeAll(async () => {
    redis = new Redis(redisUrl!, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      commandTimeout: 5000,
    });
    await redis.connect();
    database = await createTestDb();
    const db = database.db as unknown as Db;
    const sources = remoteSources({ ...connection, fetch });
    runtime = assembleMatch({ db, redis, sources, chat });
    server = createMatchServiceApp({
      ...connection,
      fetch,
      origin,
      db,
      service: runtime.service,
      features: runtime,
    });
  }, 60_000);
  afterAll(async () => {
    redis?.disconnect();
    await database?.pg.close();
  });
}

function memberRoutes() {
  it("未发布时拒绝进入推荐，会员仍可保存本场需要并读取免打扰设置", async () => {
    published = false;
    const blocked = await server.request(endpoint + "/discover", { headers });
    expect(blocked.status).toBe(403);
    expect((await server.request("/api/match/exposure", { headers })).status).toBe(200);
    const payload = { request_id: randomUUID(), text: "我需要调试定位" };
    const created = await server.request(endpoint + "/needs", {
      headers,
      method: "POST",
      body: JSON.stringify(payload),
    });
    expect(created.status).toBe(200);
    published = true;
    const feed = await server.request(endpoint + "/discover", { headers });
    expect(feed.status).toBe(200);
    expect(await feed.json()).toMatchObject({ event_id: id, items: [], phase_version: 1 });
    expect(chat).not.toHaveBeenCalled();
  });
}

function serviceRoutes() {
  it("内部核验区分调用方，旧共享凭据和跨服务读法不放行", async () => {
    const query = { ...input, session_id: randomUUID(), expected_ids: [], require_history: false };
    const check = async (caller: string, method = "sessionVisible") =>
      server.request("/internal/match/" + method, {
        method: "POST",
        headers: { Authorization: "Bearer " + caller, "Content-Type": "application/json" },
        body: JSON.stringify(query),
      });
    expect((await check("fixture")).status).toBe(401);
    expect((await check("contact.fixture-contact")).status).toBe(401);
    expect((await check("contact.fixture-contact", "recommendationSource")).status).toBe(401);
    expect((await check("api.fixture-api", "recommendationSource")).status).toBe(400);
    expect((await check("agent.fixture-agent", "feedbackSummary")).status).toBe(401);
    published = true;
    expect(await (await check("agent.fixture-agent")).json()).toEqual({ visible: true });
    published = false;
    expect(await (await check("agent.fixture-agent")).json()).toEqual({ visible: false });
  });
}
