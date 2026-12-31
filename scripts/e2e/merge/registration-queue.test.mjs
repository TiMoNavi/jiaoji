// 内存库仅复核业务路径。等锁、排队和真实 Redis 投递证据由合并专项另取。
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { test } from "node:test";
import { replay } from "../member-home-replay.mjs";
import { responseData } from "../http-data.mjs";
import { draft, publish, send } from "../registration-client.mjs";
import {
  verifyExport,
  prepareRoom,
  verifyEdits,
  verifyUndo,
  withdraw,
} from "./registration-changes.mjs";
import { failPromotion } from "./registration-faults.mjs";
import {
  checkInbox,
  receipts,
  requestsFor,
  retryWithoutDuplicates,
  silent,
} from "./registration-notices.mjs";
import { participants, services, withModules } from "./registration-runtime.mjs";
import { verifyWaitlistReply } from "./registration-waitlist-reply.mjs";
import {
  initialLine,
  promotedLine,
  queueSnapshot,
  waitlistWinner,
} from "./registration-waitlist.mjs";

const local = createRequire(new URL("../../../services/event/package.json", import.meta.url));
const { Hono } = local("hono");
const origin = "https://paper-queue.invalid";
const session = async (request) => request.headers.get("X-Participant");

test("不能把提前返回、满员冲突、审批或第二个成功当成 49 人排队", () => {
  const people = Array.from({ length: participants }, () => ({ id: randomUUID() }));
  const waiting = people.map(() => ({ value: { state: "waitlisted" } }));
  const active = { value: { state: "active" } };
  const correct = waiting.with(7, active);
  assert.equal(waitlistWinner(correct, people), people[7]);
  for (const bad of [active, { error: { code: "conflict" } }, { value: { state: "pending" } }])
    assert.throws(() => waitlistWinner(correct.with(0, bad), people));
  assert.throws(() => waitlistWinner(waiting, people));
  assert.throws(() => waitlistWinner(correct.slice(0, -1), people));
});

function reader(pg) {
  return async (parts, ...values) => {
    const query = parts.reduce((text, part, index) => text + "$" + index + part);
    return (await pg.query(query, values)).rows;
  };
}

function actor(app, deliver) {
  const id = randomUUID();
  return {
    id,
    async request(path, { method, body, inviteCode }) {
      const headers = { Origin: origin, "X-Participant": id, "Content-Type": "application/json" };
      if (inviteCode) headers["X-Invite-Code"] = inviteCode;
      const result = await app.request(origin + path, {
        method,
        headers,
        body: JSON.stringify(body),
      });
      if (method !== "GET") await deliver();
      return { data: await responseData(result), status: result.status, headers: result.headers };
    },
  };
}

async function routes(load, db, clock) {
  const { relayOutbox } = await load("@jiaoji/service-kit");
  const { modules } = await load("@jiaoji/event/compose/modules");
  const { createDirectory } = await import("../../../apps/api/src/directory.ts");
  const { createPublicationReader } = await import("../../../services/profile/src/public.ts");
  const { createNotifications } = await import("../../../apps/api/src/notifications.ts");
  const { createReports } = await import("../../../apps/api/src/reports/index.ts");
  const { createContactApi } = await import("../../../services/contact/src/public.ts");
  const { API_ERROR_STATUS } = await load("@jiaoji/schema");
  const card = (id) => ({ id, status: "active", displayName: "纸艺学员" + id.slice(0, 8) });
  const cards = async (ids) => new Map(ids.map((id) => [id, card(id)]));
  const identity = { cards: async ({ ids }) => ({ cards: ids.map(card) }) };
  const setup = modules({ db, clock, origin }, { cards, session, identity });
  const { activities, notificationApi, rosters } = setup;
  const contacts = createContactApi(db, randomUUID(), setup.sources);
  const sources = { ...setup.sources, activities, contacts };
  const api = new Hono();
  for (const mount of setup.routes) mount(api);
  const publications = createPublicationReader(db);
  const profiles = { publishedUserIds: ({ ids }) => publications.publicationList(ids) };
  createDirectory(session, origin, { signups: setup.signups, profiles }).register(api);
  createNotifications(session, origin, { notifications: notificationApi, contacts }).register(api);
  createReports(session, origin, { ...sources, rosters }).register(api);
  const app = new Hono();
  app.route("/api", api);
  app.notFound((c) => c.body(null, 501));
  app.onError((error, c) =>
    c.json({ error: { code: error.code } }, API_ERROR_STATUS[error.code] ?? 500),
  );
  const { wait } = await replay(new Hono(), db, session, origin, sources, relayOutbox);
  return { app, wait, cards, identity, finish: setup.finishReviews };
}

async function fixture(modules, load, { db, pg }) {
  let now = Date.now();
  const clock = () => new Date(now);
  const { app, wait, cards, identity, finish } = await routes(load, db, clock);
  const make = () => actor(app, wait);
  const group = { host: make(), people: Array.from({ length: 7 }, make) };
  const runtime = {
    db,
    modules,
    clock,
    cards,
    identity,
    source: "offline",
    admin: reader(pg),
    eligibleUsers: modules.eligibleUsers,
  };
  async function complete(decision) {
    now = Date.parse(decision.due);
    assert.equal(await finish(), 1);
    await wait();
  }
  return { group, runtime, complete, wait };
}

async function testPromotion({ runtime, group, wait }) {
  const { host, people } = group;
  const [winner, next] = people;
  const { signup } = services(runtime);
  const plan = await draft(host, "内存库依次候补", "open", { durationHours: 48 });
  await send(host, plan.path, "PATCH", 200, { capacity: 1 });
  const event = await publish(plan);
  for (const person of people) await signup.join(person.id, event.code);
  const before = await queueSnapshot(runtime, event);
  const line = initialLine(event, before, people, winner);
  assert.equal(line[0].user_id, next.id);
  await failPromotion(runtime, event, winner, next);
  assert.deepEqual(await queueSnapshot(runtime, event), before);
  await silent(runtime, event);
  await signup.leave(winner.id, event.id);
  await wait();
  const expected = [{ kind: "waitlist_promoted", version: 1, recipients: [next] }];
  const sent = await retryWithoutDuplicates(runtime, event, expected, () =>
    send(winner, event.path + "/leave", "POST", 204),
  );
  // 仅在内存库模拟中继重放同一条写入，必须复用原消息编号。
  const replayed = await runtime.admin`update shared.outbox set delivered_at=null
    where key=${event.id} and topic='notification.requested' and delivered_at is not null returning id`;
  assert.equal(replayed.length, 1);
  await wait();
  assert.deepEqual(await receipts(runtime, event, expected), sent);
  const after = await queueSnapshot(runtime, event);
  promotedLine(event, before, after, winner, next);
  assert.throws(() => promotedLine(event, before, after, winner, people[2]));
  // 递补成功的成员和仍在候补的人都不能读取主办方名单。
  for (const person of [next, people[2]]) await send(person, event.path + "/members", "GET", 404);
  await checkInbox(event, next, sent);
  await checkInbox(event, winner, []);
  await assert.rejects(receipts(runtime, event, []), /通知请求数量不符/);
  await assert.rejects(
    receipts(runtime, event, [{ ...expected[0], recipients: [winner] }]),
    /收件人/,
  );
}

async function testManagement({ runtime, group, complete }) {
  const room = await prepareRoom(group);
  const later = await withdraw(runtime, room);
  await complete(later);
  await verifyUndo(runtime, room);
  await verifyEdits(runtime, room);
  await verifyExport(runtime, room);
}

async function testNumericOrder({ runtime, group }) {
  const event = { id: randomUUID() };
  const kind = "event_change";
  const expected = [1, 2].map((version) => ({ version, kind, recipients: [group.host] }));
  for (const { version } of expected) {
    const data = {
      event_id: event.id,
      target_id: event.id,
      kind,
      version,
      recipient_ids: [group.host.id],
      occurred_at: runtime.clock().toISOString(),
    };
    await runtime.admin`insert into shared.outbox(id, topic, key, payload, delivered_at)
      values (${998 + version}, 'notification.requested', ${event.id}, ${JSON.stringify(data)}::jsonb, now())`;
  }
  const requests = await requestsFor(runtime, event, expected);
  assert.deepEqual(
    requests.map((row) => row.id),
    ["offline:999", "offline:1000"],
  );
}

test("内存库实际活动、报名、投递及读取流程", (t) =>
  withModules(async (modules, load) => {
    const { createTestDb } = await load("@jiaoji/db/testing");
    const memory = await createTestDb();
    try {
      const setup = await fixture(modules, load, memory);
      await t.test("队首递补失败回滚、重试及退出幂等", () => testPromotion(setup));
      await t.test("审批撤销、到期对照、改期改地点和取消的实际通知与导出", () =>
        testManagement(setup),
      );
      await t.test("发件箱从 999 跨到 1000 仍按写入序号核对", () => testNumericOrder(setup));
      await t.test("临时加必答题后仅正式补答递补，重放和满员补答不多发", () =>
        verifyWaitlistReply(setup.runtime, setup.group),
      );
    } finally {
      await memory.pg.close();
    }
  }));
