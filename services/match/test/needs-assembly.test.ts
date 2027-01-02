import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { eq } from "drizzle-orm";
import type { Redis } from "ioredis";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { needs } from "../src/db";
import { createMatchServiceApp } from "../src/main";
import type { NeedSources } from "../src/needs/access";
import { createNeedsEraser } from "../src/needs/retention";
import type { MatchService } from "../src/service";

const owner = randomUUID();
const event = randomUUID();
const admission = randomUUID();
const origin = "https://test.invalid";
const secretText = "希望有人协助分拣临时展览物料";
const endpoint = "/api/match/events/" + event + "/needs";
let database: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;

beforeAll(async () => {
  database = await createTestDb();
  db = database.db as unknown as Db;
}, 60_000);
afterAll(async () => {
  await database.pg.close();
});

function gate() {
  return {
    id: event,
    title: "虚构：流动展厅",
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
}

function connections() {
  const state = { admission: admission as string | undefined };
  const calls: { path: string; body: string }[] = [];
  const fetch: typeof globalThis.fetch = async (url, options) => {
    const path = new URL(String(url)).pathname;
    calls.push({ path, body: String(options?.body) });
    if (path === "/internal/identity/authenticate") return Response.json({ user_id: owner });
    if (path === "/internal/event/gates") return Response.json({ events: [gate()] });
    if (path === "/internal/signup/roster")
      return Response.json({
        members: [{ id: owner, role: "member", admission_id: state.admission }],
      });
    if (path === "/internal/identity/cards")
      return Response.json({
        cards: [
          { id: owner, status: "active", displayName: "方未", handle: null, avatarUpdatedAt: null },
        ],
      });
    return new Response(null, { status: 404 });
  };
  return { state, calls, fetch };
}

function application() {
  const { state, calls, fetch } = connections();
  const app = createMatchServiceApp({
    db,
    origin,
    token: "fictional",
    fetch,
    service: {} as MatchService,
    identityUrl: origin,
    eventUrl: origin,
    signupUrl: origin,
    activityUrl: origin,
    profileUrl: origin,
    rosterUrl: origin,
    contactUrl: origin,
  });
  const headers = { Cookie: "fictional", Origin: origin, "Content-Type": "application/json" };
  const send = () =>
    app.request(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        request_id: randomUUID(),
        text: secretText,
        visibility: "recommendation_only",
      }),
    });
  return { app, send, state, calls, headers };
}

it("按生产路由挂载，旧入场信息不放行，写需要不调用模型、画像或把正文发给其他服务", async () => {
  const { send, app, state, calls, headers } = application();
  expect((await app.request(endpoint, { headers: { Origin: origin } })).status).toBe(401);
  state.admission = undefined;
  expect((await send()).status).toBe(403);
  state.admission = admission;
  const response = await send();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await response.json()).toMatchObject({
    text: secretText,
    visibility: "recommendation_only",
  });
  const peerView = await app.request(endpoint + "/members/" + owner, { headers });
  expect(await peerView.json()).toEqual({ items: [] });
  expect(JSON.stringify(calls)).not.toContain(secretText);
  expect(calls.map((call) => call.path).some((path) => /profile|tools|agent/.test(path))).toBe(
    false,
  );
});

function delivery() {
  let pending: string[] = [];
  const ack = vi.fn(async () => 1);
  const redis = {
    async xautoclaim() {
      return ["0-0", []];
    },
    async xreadgroup() {
      return [["stream", [["1-0", pending]]]];
    },
    xack: ack,
  } as unknown as Redis;
  const state = { deleting: false, exists: true };
  const sources = {
    identity: {
      async isDeleting() {
        return { deleting: state.deleting };
      },
    },
    events: {
      async gates() {
        return { events: state.exists ? [gate()] : [] };
      },
    },
  } as unknown as NeedSources;
  const consumer = createNeedsEraser(db, sources, redis);
  const send = async (topic: string, payload: object, id: string = randomUUID()) => {
    pending = ["id", id, "topic", topic, "key", "fiction", "payload", JSON.stringify(payload)];
    expect(await consumer.poll()).toBe(1);
  };
  return { state, send, ack };
}

it("消费端须重新确认注销和活动删除，已处理的事件重投不再执行", async () => {
  const { send, ack, state } = delivery();
  const actor = randomUUID(),
    foreign = randomUUID();
  const row = (userId: string) => ({
    requestId: randomUUID(),
    eventId: event,
    userId,
    admissionId: admission,
    text: secretText,
    visibility: "recommendation_only" as const,
  });
  const find = (id: string) => db.select().from(needs).where(eq(needs.userId, id));
  await db.insert(needs).values([row(actor), row(foreign)]);
  const payload = { user_id: actor, requested_at: new Date().toISOString() };
  const topic = "account.deletion_requested";
  const same = randomUUID();
  await send(topic, payload, same);
  state.deleting = true;
  await send(topic, payload, same);
  expect(await find(actor)).toHaveLength(1);
  await send(topic, payload);
  expect(await find(actor)).toEqual([]);
  await send("event.deleted", { event_id: event });
  expect(await find(foreign)).toHaveLength(1);
  state.exists = false;
  await send("event.deleted", { event_id: event });
  expect(await find(foreign)).toEqual([]);
  expect(ack).toHaveBeenCalledTimes(5);
});
