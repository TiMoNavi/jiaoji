import { createHash, randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { CONTACT_INTERNAL } from "@jiaoji/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { contactAccessLog, contactGrants } from "../src/db";
import { contactCallers, createContactService } from "../src/main";
import { createContactApi } from "../src/public";
import { campus } from "./fixtures/campus";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(async () => memory?.pg.close());

const hidden = { accepted: false, recommendation_id: null };
type Campus = ReturnType<typeof campus>;

async function introduction() {
  const room = campus(db);
  const { alice, bob, event, proofs, submit, api } = room;
  const recommendation_id = randomUUID();
  proofs.set(recommendation_id, {
    recommendation_id,
    event_id: event,
    user_id: alice,
    target_id: bob,
  });
  const grant_id = await submit(alice, bob, event, { recommendation_id });
  const source = (user_id: string, event_id = event) =>
    api.meetingSource({ user_id, event_id, grant_id });
  return { ...room, grant_id, recommendation_id, source };
}

async function pending(room: Campus, user_id: string, count: number, event_id = room.event) {
  const { incoming } = (await room.inbox(user_id)) as {
    incoming: { event_id: string; status: string }[];
  };
  const matching = incoming.filter((row) => row.event_id === event_id && row.status === "pending");
  expect(matching).toHaveLength(count);
  expect(await room.api.pending({ event_id, user_id })).toEqual({ count });
}

it("本场介绍同意后仅双方可反馈，原发起来源查询仍只允许发起者", async () => {
  const room = await introduction();
  const { alice, bob, charlie, host, event, grant_id, recommendation_id, source, decide, api } =
    room;
  const other = host([alice, bob]);
  for (const user of [alice, bob, charlie]) expect(await source(user)).toEqual(hidden);
  expect((await decide(grant_id, bob)).status).toBe(200);
  for (const user of [alice, bob]) {
    expect(await source(user)).toEqual({ accepted: true, recommendation_id });
    expect(await source(user, other)).toEqual(hidden);
  }
  expect(await source(charlie)).toEqual(hidden);
  expect(await api.introductionSource({ event_id: event, grant_id, user_id: bob })).toEqual({
    found: false,
    ...hidden,
  });
  expect(await db.select().from(contactAccessLog)).toHaveLength(0);
});

it("忽略、非介绍交换、换入场号和双方任一方失去资格均不能反馈", async () => {
  const room = await introduction();
  const { alice, bob, source, grant_id, decide, event, arrive, people } = room;
  await decide(grant_id, bob, "ignored");
  expect(await source(alice)).toEqual(hidden);
  const update = (fields: Partial<typeof contactGrants.$inferInsert>) =>
    db.update(contactGrants).set(fields).where(eq(contactGrants.id, grant_id));
  await update({ status: "accepted", via: "qr_mutual" });
  expect(await source(bob)).toEqual(hidden);
  await update({ via: "request", revokedAt: new Date() });
  expect(await source(alice)).toEqual(hidden);
  await update({ revokedAt: null });
  people.set(alice, "suspended");
  expect(await source(bob)).toEqual(hidden);
  people.set(alice, "active");
  arrive(event, bob);
  for (const who of [alice, bob]) expect(await source(who)).toEqual(hidden);
});

it("普通介绍没有推荐编号，活动结束仍可反馈，到满 30 天的瞬间截止", async () => {
  const { services, event, alice, bob, published, submit, decide } = campus(db);
  const grant_id = await submit();
  await decide(grant_id, bob);
  const ended = Date.parse("2031-06-15T01:00:00Z");
  const cutoff = ended + 30 * 24 * 60 * 60 * 1000;
  const gate = published.get(event)!;
  gate.ends_at = new Date(ended).toISOString();
  const time = new Date(ended);
  const api = createContactApi(db, randomUUID(), { ...services, clock: () => time });
  const source = () => api.meetingSource({ event_id: event, user_id: alice, grant_id });
  for (const instant of [ended - 1, ended, cutoff - 1]) {
    time.setTime(instant);
    expect(await source()).toEqual({ accepted: true, recommendation_id: null });
  }
  time.setTime(cutoff);
  expect(await source()).toEqual(hidden);
  gate.ends_at = "未知";
  expect(await source()).toEqual(hidden);
  gate.ends_at = null;
  expect(await source()).toEqual({ accepted: true, recommendation_id: null });
  gate.status = "draft";
  expect(await source()).toEqual(hidden);
});

it("首页只计本场尚能回应的入站申请，与列表同口径，跨场积压仍分开", async () => {
  const room = campus(db);
  const { alice, bob, charlie, event, host, api, submit, decide } = room;
  const other = host([bob, charlie]);
  const first = await submit();
  const second = await submit(charlie, bob, other);
  await submit(alice, charlie, event);
  await pending(room, bob, 1);
  await pending(room, bob, 1, other);
  await pending(room, alice, 0);
  await pending(room, charlie, 1);
  expect(await api.pendingIntroductions({ user_ids: [bob] })).toEqual({
    items: [{ user_id: bob, count: 2, with_message: 2, without_message: 0 }],
  });
  await decide(first, bob, "ignored");
  await pending(room, bob, 0);
  await pending(room, bob, 1, other);
  await decide(second, bob);
  await pending(room, bob, 0, other);
});

it("移出、重新进场、撤销、到期、未发布或停用账号立即从待处理数中扣除", async () => {
  const room = campus(db);
  const { event, alice, bob, charlie, rooms, published, submit, arrive, people } = room;
  const grant = await submit();
  await submit(charlie, bob, event);
  await pending(room, bob, 2);
  const gate = published.get(event)!;
  gate.status = "draft";
  await pending(room, bob, 0);
  gate.status = "published";
  gate.ends_at = new Date(0).toISOString();
  await pending(room, bob, 0);
  gate.ends_at = null;
  people.delete(alice);
  await pending(room, bob, 1);
  people.set(alice, "active");
  const sender = rooms.get(event)!.get(charlie)!;
  sender.state = "removed";
  await pending(room, bob, 1);
  sender.state = "active";
  await db.update(contactGrants).set({ revokedAt: new Date() }).where(eq(contactGrants.id, grant));
  await pending(room, bob, 1);
  arrive(event, bob);
  await pending(room, bob, 0);
});

it("权限核验期间撤销介绍不会保留待办或反馈来源，上游失败不能冒充无待办", async () => {
  const room = await introduction();
  const { services, grant_id, event, bob, api, source, decide } = room;
  const input = { event_id: event, user_id: bob };
  const roster = services.signups.roster;
  services.signups.roster = async () => {
    throw Error("暂时无法核对");
  };
  await expect(api.pending(input)).rejects.toThrow();
  services.signups.roster = async (request) => {
    await db
      .update(contactGrants)
      .set({ revokedAt: new Date() })
      .where(eq(contactGrants.id, grant_id));
    return roster(request);
  };
  expect(await api.pending(input)).toEqual({ count: 0 });
  await db.update(contactGrants).set({ revokedAt: null }).where(eq(contactGrants.id, grant_id));
  const during = services.signups.roster;
  services.signups.roster = roster;
  await decide(grant_id, bob);
  services.signups.roster = during;
  expect(await source(bob)).toEqual(hidden);
});

it("仅 match 可查反馈资格、仅 api 可取本人计数，契约不接收多余字段", () => {
  const callers = { api: "a", match: "m", notify: "n", profile: "p" };
  expect(Object.keys(contactCallers("meetingSource", callers))).toEqual(["match"]);
  expect(Object.keys(contactCallers("incomingSource", callers))).toEqual(["match"]);
  expect(Object.keys(contactCallers("availableIntroductions", callers))).toEqual(["notify"]);
  expect(Object.keys(contactCallers("pending", callers))).toEqual(["api"]);
  for (const method of [
    "contactSection",
    "contactImage",
    "qrSettings",
    "setQrAudience",
    "confirmRead",
  ])
    expect(Object.keys(contactCallers(method, callers))).toEqual(["api"]);
  const { pending, meetingSource } = CONTACT_INTERNAL;
  const pair = { event_id: randomUUID(), user_id: randomUUID() };
  expect(pending.input.safeParse({ ...pair, grant_id: randomUUID() }).success).toBe(false);
  expect(pending.output.safeParse({ count: 1, items: [] }).success).toBe(false);
  expect(
    meetingSource.input.safeParse({ ...pair, grant_id: randomUUID(), target_id: randomUUID() })
      .success,
  ).toBe(false);
  expect(meetingSource.output.safeParse({ ...hidden, message: "说明" }).success).toBe(false);
  expect(
    meetingSource.output.safeParse({ ...hidden, recommendation_id: randomUUID() }).success,
  ).toBe(false);
});

it("旧共享令牌不能访问需要区分调用者的新接口", async () => {
  const origin = "https://campus.test";
  const token = randomUUID();
  const app = createContactService({
    db,
    origin,
    token,
    contactKey: randomUUID(),
    eventUrl: origin,
    signupUrl: origin,
    identityUrl: origin,
    matchUrl: origin,
    fetch: async () => {
      throw Error("不应发起内部调用");
    },
  });
  for (const method of [
    "pending",
    "meetingSource",
    "availableIntroductions",
    "incomingSource",
    "contactSection",
    "contactImage",
    "qrSettings",
    "setQrAudience",
    "confirmRead",
  ]) {
    const response = await app.request("/internal/contact/" + method, {
      method: "POST",
      headers: { Authorization: "Bearer " + token },
      body: JSON.stringify({ event_id: randomUUID(), user_id: randomUUID() }),
    });
    expect(response.status).toBe(401);
  }
});

it("待处理数以活动截止瞬间为界，旧介绍须能证明当时已经入场", async () => {
  const { services, event, published, rooms, submit, decide, bob, alice } = campus(db);
  const grant_id = await submit();
  const end = Date.parse("2030-05-01T18:30:00+08:00");
  published.get(event)!.ends_at = new Date(end).toISOString();
  const clock = new Date(end - 1);
  const api = createContactApi(db, randomUUID(), { ...services, clock: () => clock });
  const input = { event_id: event, user_id: bob };
  expect(await api.pending(input)).toEqual({ count: 1 });
  clock.setTime(end);
  expect(await api.pending(input)).toEqual({ count: 0 });
  expect((await decide(grant_id, bob)).status).toBe(200);
  await db
    .update(contactGrants)
    .set({ requesterAdmissionId: null, targetAdmissionId: null })
    .where(eq(contactGrants.id, grant_id));
  expect(await api.meetingSource({ ...input, grant_id })).toEqual({
    accepted: true,
    recommendation_id: null,
  });
  rooms.get(event)!.get(alice)!.joined_at = null;
  expect(await api.meetingSource({ ...input, grant_id })).toEqual(hidden);
});

it("具名 api 可读空待办，不能代推荐服务确认见面，其他服务不能查个人待办", async () => {
  const origin = "https://campus.test";
  const token = randomUUID();
  const hash = createHash("sha256").update(token).digest("hex");
  const app = createContactService({
    db,
    origin,
    token: randomUUID(),
    contactKey: randomUUID(),
    callers: { api: hash, profile: hash },
    signupUrl: origin,
    eventUrl: origin,
    identityUrl: origin,
    matchUrl: origin,
    fetch: async () => {
      throw Error("空待办无需查询其他服务");
    },
  });
  const invoke = (method: string, caller: string) =>
    app.request("/internal/contact/" + method, {
      method: "POST",
      headers: { Authorization: "Bearer " + caller + "." + token },
      body: JSON.stringify({ event_id: randomUUID(), user_id: randomUUID() }),
    });
  const result = await invoke("pending", "api");
  expect(result.status).toBe(200);
  expect(await result.json()).toEqual({ count: 0 });
  expect((await invoke("pending", "profile")).status).toBe(401);
  expect((await invoke("meetingSource", "api")).status).toBe(401);
});
