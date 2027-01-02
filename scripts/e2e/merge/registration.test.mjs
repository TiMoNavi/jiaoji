// PGlite 只用于核实业务流程与失败回滚。50 个后端同时等锁另由真实 PostgreSQL 联调证明。
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { draft, publish, send } from "../registration-client.mjs";
import { configure } from "../registration-forms.mjs";
import { answer, credential } from "./registration.mjs";
import { failClaim, failEligibility, failMessage } from "./registration-faults.mjs";
import { waiters, winnerOf } from "./registration-locks.mjs";
import { membershipChange, notification, oneAdmission } from "./registration-records.mjs";
import { participants, services, stage, withModules } from "./registration-runtime.mjs";

const local = createRequire(new URL("../../../services/event/package.json", import.meta.url));
const load = (name) => import(pathToFileURL(local.resolve(name)));
const origin = "https://paper-workshop.invalid";
const session = async (request) => request.headers.get("X-Participant");
const question = {
  id: "color",
  label: "想用什么颜色的纸",
  required: true,
  active: true,
  kind: "short_text",
};

test("只认一名入场和其余 49 个业务满员；超时、错误冲突、待审或超额都失败", () => {
  const actors = Array.from({ length: participants }, () => ({ id: randomUUID() }));
  const results = actors.map(() => ({ error: { code: "conflict", message: "名额已满" } }));
  results[7] = { value: { state: "active" } };
  assert.ok(winnerOf(results, actors) === actors[7]);
  for (const wrong of [
    { error: { code: "unavailable", message: "名额已满" } },
    { error: { code: "conflict", message: "报名已经截止" } },
    { value: { state: "pending" } },
    { value: { state: "active" } },
  ])
    assert.throws(() => winnerOf(results.with(0, wrong), actors));
  assert.throws(() => winnerOf(results.slice(0, 49), actors));
});

test("数据库和服务异常只报告检查步骤，不能打印连接、凭据或答卷", async () => {
  const marker = randomUUID();
  await assert.rejects(
    stage("核验", async () => {
      throw new Error(marker);
    }),
    (error) => error.message.includes("核验") && !error.message.includes(marker) && !error.cause,
  );
});

function reader(pg) {
  return async (parts, ...values) => {
    const query = parts.reduce((text, part, index) => text + "$" + index + part);
    return (await pg.query(query, values)).rows;
  };
}

async function localRoutes(runtime) {
  const { Hono } = local("hono");
  const { createEventModule } = await load("@jiaoji/event");
  const { createRosterApi } = await load("@jiaoji/roster/public");
  const { createRosterModule } = await load("@jiaoji/roster");
  const { API_ERROR_STATUS } = await load("@jiaoji/schema");
  const { signup, roster } = services(runtime);
  const { db, cards, modules } = runtime;
  const signups = modules.createSignupApi(signup);
  const rosters = createRosterApi(db, { events: modules.eventAccess(db, cards), signups });
  const event = createEventModule(db, session, origin, { signups, cards, rosters });
  const api = new Hono();
  createRosterModule(roster, session, origin).register(api);
  event.register(api);
  const app = new Hono();
  app.route("/api", api);
  app.onError((error, c) =>
    c.json({ error: { code: error.code } }, API_ERROR_STATUS[error.code] ?? 500),
  );
  return app;
}

function actor(app) {
  const id = randomUUID();
  return {
    id,
    async request(path, { method, body, inviteCode }) {
      const headers = { Origin: origin, "X-Participant": id, "Content-Type": "application/json" };
      if (inviteCode) headers["X-Invite-Code"] = inviteCode;
      const res = await app.request(origin + path, { headers, method, body: JSON.stringify(body) });
      return { status: res.status, data: res.status === 204 ? undefined : await res.json() };
    },
  };
}

async function fixture(modules, memory) {
  const { memoryRateLimiter } = await load("@jiaoji/service-kit");
  const runtime = {
    db: memory.db,
    admin: reader(memory.pg),
    cards: async (ids) => new Map(ids.map((id) => [id, { id, status: "active" }])),
    identity: {
      async digest({ phones, emails }) {
        assert.ok([...phones, ...emails].every((item) => !item));
        return { phones: phones.map(() => null), emails: emails.map(() => null) };
      },
    },
    attempts: memoryRateLimiter({ limit: 10, windowMs: 3_600_000 }),
    modules,
    eligibleUsers: modules.eligibleUsers,
  };
  const app = await localRoutes(runtime);
  return { runtime, host: actor(app), person: actor(app), ...services(runtime) };
}

async function checkEligibility({ runtime, host, person, signup }) {
  const plan = await draft(host, "报名核验", "open");
  await configure(plan, 0, [question]);
  const event = await publish(plan);
  await assert.rejects(
    signup.join(person.id, event.code),
    (error) => error.details?.registration_required,
  );
  await answer(event, person, 1);
  await failEligibility(runtime, event, person);
  await failMessage(runtime, event, person, membershipChange);
  await signup.join(person.id, event.code);
  await oneAdmission(runtime, event, person, "active");
}

async function checkApproval({ runtime, host, person, signup }) {
  const event = await publish(await draft(host, "审批核验", "approval"));
  await signup.join(person.id, event.code);
  await failMessage(runtime, event, person, notification, true);
  await failMessage(runtime, event, person, membershipChange, true);
  await signup.setMember(host.id, event.id, person.id, "approve");
  await signup.setMember(host.id, event.id, person.id, "approve");
  await oneAdmission(runtime, event, person, "active", true);
}

async function checkClaim({ runtime, host, person, roster }) {
  const plan = await draft(host, "名单核验", "open");
  const ticket = await credential(plan);
  await configure(plan, 0, [question]);
  const event = await publish(plan);
  await send(host, event.path, "PATCH", 200, { join_policy: "roster" });
  const proof = { ...ticket, invite_code: event.code };
  await assert.rejects(
    roster.claim(person.id, proof),
    (error) => error.details?.registration_required,
  );
  await answer(event, person, 1);
  await failClaim(runtime, event, person, proof);
  assert.equal((await roster.claim(person.id, proof)).admitted, true);
  const done = await oneAdmission(runtime, event, person, "active");
  assert.equal(done.checks.length, 0);
  assert.equal(done.entries.filter((item) => item.claimed_by === person.id).length, 1);
}

async function controlOnly(pg) {
  await pg.transaction(async (tx) => {
    const control = reader(tx);
    await control`select pg_advisory_xact_lock(hashtext(${randomUUID()}))`;
    const result = await waiters(control, { tag: "fixture", login: "fixture" });
    assert.deepEqual(result, { total: 0, entrants: 0, restricted: 0 });
  });
}

test("内存库执行真实模块，校验五处中断后的回滚和重试", async (t) => {
  await withModules(async (modules) => {
    const { createTestDb } = await load("@jiaoji/db/testing");
    const memory = await createTestDb();
    try {
      const room = await fixture(modules, memory);
      await t.test("检查场次锁时不把控制连接本身算作报名人", () => controlOnly(memory.pg));
      await t.test("资格复核与第一次入场写入", () => stage("资格", () => checkEligibility(room)));
      await t.test("审批通知写入、随后成员事件失败", () =>
        stage("审批", () => checkApproval(room)),
      );
      await t.test("名单认领与报名同时中断", () => stage("认领", () => checkClaim(room)));
    } finally {
      await memory.pg.close();
    }
  });
});
