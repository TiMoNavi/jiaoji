/**
 * 联系方式单独部署：两个进程各用自己的入口，经内部接口对话。联系方式服务在
 * 只能访问自己那几张表的数据库角色下跑，用来证明它确实没有直接读别人的表。
 */
import { createHash, randomUUID } from "node:crypto";
import { contactChannels } from "@jiaoji/contact/db";
import { events } from "@jiaoji/event/db";
import { eventMembers } from "@jiaoji/signup/db";
import { users } from "@jiaoji/identity/db";
import { type Db } from "@jiaoji/db";
import { CONTACT_ROLE, roleStatements } from "@jiaoji/db/roles";
import { createTestDb } from "@jiaoji/db/testing";
import {
  CONTACT_INTERNAL,
  CONTACT_SUBMISSION,
  EMPTY_EVENT_INFO,
  NotificationPage,
  type RecommendationProof,
} from "@jiaoji/schema";
import { internalClient, internalHandler } from "@jiaoji/service-kit";
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createIdentityApi } from "@jiaoji/identity/account/public";
import { createApp } from "@jiaoji/server";
import { createContactService } from "@jiaoji/contact/main";
import { createContactModule, createContactSubmission } from "@jiaoji/contact";
import { createContactApi } from "@jiaoji/contact/public";
import { createNotifyModule } from "@jiaoji/notify";
import { introductionRoutes } from "../src/introduction";
import { createNotifications } from "../src/notifications";
import { localDelivery } from "./support/local/notification-delivery";
import { createEventApi, createSignupApi } from "./support/local/events";
import { SIGNUP_INTERNAL, IDENTITY_INTERNAL, EVENT_INTERNAL } from "@jiaoji/schema";

const origin = "https://jiaoji.test";
const token = "t".repeat(32);
const key = "k".repeat(32);

let core: Awaited<ReturnType<typeof createTestDb>>;
let own: Awaited<ReturnType<typeof createTestDb>>;
let service: ReturnType<typeof createContactService>;
let contacts: ReturnType<typeof internalClient<typeof CONTACT_INTERNAL>>;
let namedContacts: typeof contacts;
let entry: ReturnType<typeof createApp>["app"];
const proofs = new Map<string, RecommendationProof>();
const alice = randomUUID();
const bob = randomUUID();
const charlie = randomUUID();

async function prepareRestrictedDatabase() {
  // 两个库装同样的数据：core 一份，联系方式服务一份（它那份切到受限角色）
  [core, own] = await Promise.all([createTestDb(), createTestDb()]);
  for (const { db } of [core, own]) {
    await db.insert(users).values([
      { id: alice, displayName: "甲", handle: "alice" },
      { id: bob, displayName: "乙", handle: "bob" },
      { id: charlie, displayName: "丙", handle: "charlie" },
    ]);
  }
  const coreDb = core.db as unknown as Db;
  const [event] = await coreDb
    .insert(events)
    .values({ info: EMPTY_EVENT_INFO, createdBy: alice, status: "published" })
    .returning();
  await coreDb.insert(eventMembers).values(
    [alice, bob, charlie].map((userId) => ({
      eventId: event!.id,
      userId,
      state: "active",
      joinedAt: new Date(),
    })),
  );
  // 联系方式服务的库里故意没有活动成员：同场与否只能来自 core
  for (const statement of roleStatements) await own.pg.exec(statement);
  await own.pg.exec(`SET ROLE ${CONTACT_ROLE}`);
  return coreDb;
}

async function session(request: Request) {
  const match = /user=([\w-]+)/.exec(request.headers.get("Cookie") ?? "");
  return match?.[1] ?? null;
}

function assembleCore(coreDb: Db) {
  const coreApp = new Hono();
  const identity = internalHandler(IDENTITY_INTERNAL, createIdentityApi(coreDb, session), token);
  const eventApi = internalHandler(EVENT_INTERNAL, createEventApi(coreDb), token);
  coreApp.post("/internal/event/:method", (c) => eventApi(c.req.param("method"), c.req.raw));
  const signupApi = internalHandler(SIGNUP_INTERNAL, createSignupApi(coreDb), token);
  coreApp.post("/internal/identity/:method", (c) => identity(c.req.param("method"), c.req.raw));
  coreApp.post("/internal/signup/:method", (c) => signupApi(c.req.param("method"), c.req.raw));

  return coreApp;
}

function connectServices(coreDb: Db) {
  const coreApp = assembleCore(coreDb);
  const via = (app: Hono): typeof fetch =>
    (async (input, init) => app.request(String(input), init)) as typeof fetch;
  const options = {
    db: own.db as unknown as Db,
    contactKey: key,
    origin,
    identityUrl: "http://core",
    eventUrl: "http://core",
    token,
    fetch: via(coreApp),
  };
  service = createContactService(options);
  contacts = internalClient("contact", CONTACT_INTERNAL, {
    url: "http://contact",
    token,
    fetch: via(service),
  });
  const callers = { api: createHash("sha256").update(token).digest("hex") };
  const named = createContactService({ ...options, callers });
  const namedConnection = { url: "http://contact", token: "api." + token, fetch: via(named) };
  namedContacts = internalClient("contact", CONTACT_INTERNAL, namedConnection);
  entry = createApp([
    introductionRoutes(session, origin, {
      contacts: internalClient("contact", CONTACT_SUBMISSION, namedConnection),
      match: {
        async recommendationSource({ recommendation_id }) {
          const proof = proofs.get(recommendation_id) ?? null;
          return { available: proof !== null, proof };
        },
      },
    }),
  ]).app;
}

function as(user: string, path: string, init: RequestInit = {}) {
  const owner = init.method === "POST" && path === "/contacts/requests" ? entry : service;
  return owner.request(`${origin}/api${path}`, {
    ...init,
    headers: { Cookie: `user=${user}`, Origin: origin, "Content-Type": "application/json" },
  });
}

describe("联系方式服务单独部署", () => {
  beforeAll(async () => {
    connectServices(await prepareRestrictedDatabase());
  }, 90_000);
  afterAll(async () => {
    await own?.pg.close();
    await core?.pg.close();
  });
  it("绕开入口的旧提交地址不能在联系服务直接发送", async () => {
    const response = await service.request(origin + "/api/contacts/requests", {
      method: "POST",
      headers: { Cookie: "user=" + alice, Origin: origin },
      body: JSON.stringify({ target_id: bob, message: "想聊聊纸桥" }),
    });
    expect(response.status).toBe(404);
  });
  registerRequestTests();
  registerConnectionTests();
  registerProofTests();
  it("入口和通知实时复核申请，已投递或尚在队列的撤回均不再显示", verifyNotices);
  registerErrorTests();
  registerQrTests();
});

function registerQrTests() {
  it("受限数据库角色和具名接口可查联系栏、复核版本和取图，共享令牌不能取图", async () => {
    const kind = "wechat";
    const base64 = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1]).toString("base64");
    await namedContacts.saveQr({ user_id: bob, kind, base64 });
    const previous = await namedContacts.qrSettings({ user_id: bob });
    expect(previous.items[0]).toMatchObject({ legacy: true, audience: "owner" });
    await namedContacts.setQrAudience({
      user_id: bob,
      kind,
      revision: previous.items[0]!.revision,
      audience: "event",
    });
    const pair = { owner_id: bob, viewer_id: alice, handle: "bob" };
    const reader = { ...pair, pub_no: 1 };
    const panel = await namedContacts.contactSection(reader);
    const item = panel.items.find((row) => row.kind === kind);
    if (!item || !("ticket" in item)) throw new Error("没有取到联系二维码");
    const request = { ...reader, kind, ticket: item.ticket } as const;
    await expect(contacts.contactImage(request)).rejects.toThrow();
    const image = await namedContacts.contactImage(request);
    expect(image.base64).toBe(base64);
    expect(await namedContacts.confirmRead({ ...pair, revision: image.revision! })).toEqual({
      valid: true,
    });
    await namedContacts.removeQr({ user_id: bob, kind });
    expect(await namedContacts.confirmRead({ ...pair, revision: image.revision! })).toEqual({
      valid: false,
    });
  });
}

function registerRequestTests() {
  it("受限角色拒绝空理由，已有来信返回原申请，暂放、补句与撤回不开放任何渠道", async () => {
    const path = "/contacts/requests";
    const post = (user: string, target_id: string, message?: string) =>
      as(user, path, { method: "POST", body: JSON.stringify({ target_id, message }) });
    expect((await post(alice, bob)).status).toBe(422);
    expect((await post(alice, bob, "  ")).status).toBe(422);
    const first = await post(alice, bob, "想了解你折纸的经验");
    expect(first.status).toBe(201);
    const { id } = (await first.json()) as { id: string };
    expect(await (await post(bob, alice, "我也想认识你")).json()).toEqual({
      id,
      status: "incoming",
      already_sent: true,
    });
    const change = (user: string, input: object) =>
      as(user, path + "/" + id, { method: "PATCH", body: JSON.stringify(input) });
    expect((await change(bob, { action: "defer" })).status).toBe(200);
    expect((await change(alice, { decision: "accepted" })).status).toBe(404);
    expect((await change(alice, { action: "append", message: "交流一下纸桥设计" })).status).toBe(
      200,
    );
    expect((await change(alice, { action: "append", message: "再补一句" })).status).toBe(409);
    const selected = await as(bob, "/contacts/inbox?peer_id=" + alice);
    expect(await selected.json()).toMatchObject({
      pending_limit: 20,
      contacts: [],
      incoming: [{ id, message: "想了解你折纸的经验\n交流一下纸桥设计", supplemented: true }],
      outgoing: [],
    });
    expect((await change(alice, { action: "withdraw" })).status).toBe(200);
    expect((await change(bob, { decision: "accepted" })).ok).toBe(false);
    expect(await contacts.connected({ a: alice, b: bob })).toEqual({ connected: false });
  });
}

function registerConnectionTests() {
  it("交换请求走完全程：认人、名片、同场都来自 core，联系方式只在本服务", async () => {
    await contacts.add({
      user_id: bob,
      input: { kind: "wechat_id", value: "bob_wx_1", label: "", audience: "connected" },
    });
    const sent = await as(alice, "/contacts/requests", {
      method: "POST",
      body: JSON.stringify({ target_id: bob, message: "想认识一下" }),
    });
    expect(sent.status).toBe(201);
    const { id } = (await sent.json()) as { id: string };
    expect((await contacts.connected({ a: alice, b: bob })).connected).toBe(false);

    const accepted = await as(bob, `/contacts/requests/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ decision: "accepted" }),
    });
    expect(accepted.status).toBe(200);
    expect(await accepted.json()).toEqual({ id, status: "accepted" });
    const inbox = (await (await as(alice, "/contacts/inbox")).json()) as {
      contacts: { name: string; channels: { value: string }[] }[];
    };
    expect(inbox.contacts).toMatchObject([{ name: "乙", channels: [{ value: "bob_wx_1" }] }]);
    expect((await contacts.connected({ a: bob, b: alice })).connected).toBe(true);
    // 主库里没有任何联系方式
    expect(await (core.db as unknown as Db).select().from(contactChannels)).toEqual([]);
  });
}

function registerErrorTests() {
  it("依赖的服务连不上时回 503，而不是服务器出错", async () => {
    const down = internalClient("contact", CONTACT_INTERNAL, {
      url: "http://contact",
      token,
      fetch: (async () => {
        throw new TypeError("fetch failed");
      }) as typeof fetch,
    });
    const { app } = createApp([
      (api) => api.get("/x", async (c) => c.json(await down.list({ user_id: bob }))),
    ]);
    const response = await app.request("/api/x");
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: { code: "unavailable" } });
  });

  it("没登录拿不到收件箱；内部接口没有密钥进不来", async () => {
    expect((await service.request(`${origin}/api/contacts/inbox`)).status).toBe(401);
    expect((await service.request(`${origin}/api/contacts/requests`)).status).toBe(401);
    const response = await service.request("/internal/contact/list", {
      method: "POST",
      headers: { authorization: `Bearer ${"x".repeat(32)}` },
      body: JSON.stringify({ user_id: bob }),
    });
    expect(response.status).toBe(401);
  });
}

function registerProofTests() {
  it("具名入口与受限服务按本次双方入场核对，原号重放只取回执", async () => {
    const seats = await (core.db as unknown as Db).select().from(eventMembers);
    const sender = seats.find((row) => row.userId === alice)!;
    const receiver = seats.find((row) => row.userId === charlie)!;
    const recommendation_id = randomUUID();
    const source = { event_id: sender.eventId, target_id: charlie, recommendation_id };
    const proof = {
      ...source,
      user_id: alice,
      requester_admission_id: sender.admissionId,
      target_admission_id: receiver.admissionId,
    };
    const input = { ...source, request_id: randomUUID(), message: "请教纸桥的受力" };
    const post = (fields: object = {}) =>
      as(alice, "/contacts/requests", {
        method: "POST",
        body: JSON.stringify({ ...input, ...fields }),
      });
    expect((await post({ proof })).status).toBe(422);
    expect((await post()).status).toBe(403);
    proofs.set(recommendation_id, { ...proof, target_admission_id: randomUUID() });
    expect((await post()).status).toBe(403);
    proofs.set(recommendation_id, proof);
    const sent = await post();
    expect(sent.status).toBe(201);
    const receipt = CONTACT_SUBMISSION.submitIntroduction.output.parse(await sent.json());
    expect(receipt).toEqual({ id: expect.any(String), status: "pending", already_sent: false });
    proofs.delete(recommendation_id);
    const replay = await post();
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual({ ...receipt, already_sent: true });
    expect((await post({ request_id: randomUUID() })).status).toBe(403);
  });
}

// 沿用本机的内存事件传输，仍由两端的正式核验逻辑决定是否投递和展示。
function noticeFixture(db: Db) {
  const sources = {
    events: createEventApi(db),
    signups: createSignupApi(db),
    identity: createIdentityApi(db, session),
  };
  const contacts = createContactApi(db, key, sources);
  const { internal, service, register } = createNotifyModule(db, session, origin, sources);
  const deliver = localDelivery(db, sources, service.flush, internal, contacts.notificationTarget);
  const notices = createNotifications(session, origin, { notifications: internal, contacts });
  const { app } = createApp([
    createContactModule(db, session, origin, key, sources),
    register,
    notices.register,
  ]);
  const { submitIntroduction } = createContactSubmission(db, sources);
  const withdraw = (user: string, id: string) =>
    app.request(origin + "/api/contacts/requests/" + id, {
      method: "PATCH",
      headers: { Cookie: "user=" + user, Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "withdraw" }),
    });
  return { app, deliver, submitIntroduction, withdraw };
}

async function verifyNotices() {
  const db = core.db as unknown as Db;
  const { app, deliver, submitIntroduction, withdraw } = noticeFixture(db);
  const [event] = await db.select().from(events);
  const input = { event_id: event!.id, target_id: charlie, message: "请教折纸技巧" };
  const path = origin + "/api/events/" + event!.id + "/notifications";
  const get = async (suffix = "") =>
    (await app.request(path + suffix, { headers: { Cookie: "user=" + charlie } })).json();
  const first = await submitIntroduction({ user_id: alice, input, proof: null });
  expect(await deliver()).toBe(1);
  const page = NotificationPage.parse(await get());
  expect(page).toMatchObject({ unread_count: 1, items: [{ kind: "introduction" }] });
  expect(JSON.stringify(page)).not.toMatch(new RegExp([first.id, alice, input.message].join("|")));
  const item = "/" + page.items[0]!.id + "/open";
  expect(await get(item)).toMatchObject({ status: "available", target: { target_id: first.id } });
  expect((await withdraw(alice, first.id)).status).toBe(200);
  expect(await get(item)).toMatchObject({ status: "expired" });
  const second = await submitIntroduction({ user_id: bob, input, proof: null });
  expect((await withdraw(bob, second.id)).status).toBe(200);
  expect(await deliver()).toBe(1);
  expect(await deliver()).toBe(0);
  expect(await get()).toEqual({ items: [], unread_count: 0, next_cursor: null });
}
