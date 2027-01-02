/* eslint-disable @typescript-eslint/no-explicit-any -- 测试里直接读 JSON 响应和工具返回，不逐个声明类型 */
import { randomUUID } from "node:crypto";
import { consents, users } from "@jiaoji/identity/db";
import { conversations, messages } from "@jiaoji/agent/db";
import { EMPTY_EVENT_INFO } from "@jiaoji/schema";
import { events } from "@jiaoji/event/db";
import { eventMembers } from "@jiaoji/signup/db";
import { facts } from "@jiaoji/profile/db";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { CONTACT_TABLES, NO_CONTACTS_ROLE, roleStatements } from "@jiaoji/db/roles";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "@jiaoji/server";
import { createDbMatchData } from "./support/local/match-data";
import { createProfileApi, createProfileModule } from "./support/local/profile";

const origin = "https://jiaoji.test";

/** 推荐读真实成员数据的权限矩阵：谁能被读到、读到哪些事实 */
let testDb: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
let profile: ReturnType<typeof createProfileModule>;
let app: ReturnType<typeof createApp>["app"];
let eventId: string;
let otherEventId: string;

beforeAll(async () => {
  testDb = await createTestDb();
  db = testDb.db as unknown as Db;
  profile = createProfileModule(db, async (request) => request.headers.get("X-Test-User"), origin);
  app = createApp([profile.register]).app;
  const host = randomUUID();
  await db.insert(users).values({ id: host, displayName: "主办方", handle: "host" });
  const [first, second] = await Promise.all([
    db
      .insert(events)
      .values({ info: EMPTY_EVENT_INFO, status: "published", createdBy: host })
      .returning({ id: events.id }),
    db
      .insert(events)
      .values({ info: EMPTY_EVENT_INFO, status: "published", createdBy: host })
      .returning({ id: events.id }),
  ]);
  eventId = first[0]!.id;
  otherEventId = second[0]!.id;
}, 60_000);
afterAll(async () => testDb?.pg.close());

const tool = (name: string) => profile.tools.find((entry) => entry.definition.name === name)!;
const post = (userId: string, path: string, payload: unknown) =>
  app.request(`${origin}/api${path}`, {
    method: "POST",
    headers: { "X-Test-User": userId, Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

interface PersonOptions {
  member?: "active" | "left" | "none";
  inEvent?: string;
  /** true：已同意；false：本人关过（有撤销记录）；none：从没有记录（发布时默认开启） */
  consent?: boolean | "none";
  publish?: boolean;

  extra?: { audience?: string; aiUse?: string[] };
  role?: "organizer" | "member";
}

async function enter(name: string, opts: PersonOptions) {
  const userId = randomUUID();
  await db.insert(users).values({
    id: userId,
    displayName: name,
    handle: `u${userId.slice(0, 8)}`,
  });
  if ((opts.member ?? "active") !== "none")
    await db.insert(eventMembers).values({
      eventId: opts.inEvent ?? eventId,
      userId,
      state: opts.member ?? "active",
      role: opts.role ?? "member",
      joinedAt: new Date(),
    });
  const consent = opts.consent ?? true;
  if (consent !== "none")
    await db.insert(consents).values({
      userId,
      purpose: "match",
      policyVersion: "t",
      grantedAt: new Date(),
      ...(consent ? {} : { revokedAt: new Date() }),
    });
  return userId;
}

function draft(name: string) {
  return {
    ops: [
      {
        op: "add",
        origin: "said",
        block: "cover",
        value: { headline: `${name}：做数据可视化` },
        text: `${name}：做数据可视化`,
        quote: `我是${name}，做数据可视化`,
      },
      {
        op: "add",
        origin: "said",
        block: "offers",
        value: { title: "D3", description: "擅长 D3 做可视化" },
        text: "擅长 D3 做可视化",
        quote: "我擅长 D3 做可视化",
      },
      {
        op: "add",
        origin: "said",
        block: "interests",
        value: { title: "爬山" },
        text: "爬山",
        quote: "这条别让外人看：我平时爱好爬山",
        audience: "owner",
      },
    ],
  };
}

async function propose(userId: string, name: string) {
  const conversationId = randomUUID();
  await db.insert(conversations).values({ id: conversationId, userId, module: "profile" });
  const said = [
    `我是${name}，做数据可视化`,
    "我擅长 D3 做可视化",
    "这条别让外人看：我平时爱好爬山",
    "联系我 13800000000",
  ];
  for (const [i, content] of said.entries())
    await db.insert(messages).values({
      conversationId,
      seq: i + 1,
      role: "user",
      content,
      createdAt: new Date(Date.now() + i * 1000),
    });
  const ctx = { emitUi: async () => randomUUID() };
  const run = async (n: string, input: unknown) =>
    (await tool(n).run({ userId, conversationId, turn: 1 }, input, ctx)) as any;
  const result = await run("profile_propose", draft(name));
  expect(result.rejected).toEqual([]);
  return result.applied.map((a: any) => a.fact_id as string) as string[];
}

/** 一个人：入场、同意推荐，说几句话、写进草稿；publish 为真则发布 */
async function person(name: string, opts: PersonOptions = {}) {
  const userId = await enter(name, opts);
  const ids = await propose(userId, name);
  if (opts.extra)
    await db
      .update(facts)
      .set({
        ...(opts.extra.audience ? { audience: opts.extra.audience as never } : {}),
        ...(opts.extra.aiUse ? { aiUse: opts.extra.aiUse } : {}),
      })
      .where(eq(facts.id, ids[1]!));
  // “能给”要本人确认才生效（AI 不能替他写）：模拟本人在界面上点“对”
  expect((await post(userId, "/me/profile/facts/confirm", { facts: [ids[1]] })).status).toBe(200);
  if (opts.publish ?? true)
    expect((await post(userId, "/me/profile/publish", {})).status).toBe(200);
  return { userId, ids, name };
}

const data = () => createDbMatchData(db);
const texts = (cards: { userId: string; facts: { text: string }[] }[], id: string) =>
  cards.find((c) => c.userId === id)?.facts.map((f) => f.text);

async function prepareMembers() {
  const me = await person("读者", {});
  const ok = await person("甲");
  const ghost = await person("未发布", { publish: false });
  const noConsent = await person("关了推荐", { consent: false });
  const left = await person("已退出", { member: "left" });
  const elsewhere = await person("别的活动", { inEvent: otherEventId });
  const outsider = await person("没入场", { member: "none" });
  return { me, ok, ghost, noConsent, left, elsewhere, outsider };
}

async function authorizedMembers(members: Awaited<ReturnType<typeof prepareMembers>>) {
  const { me, ok, ghost, noConsent, left, elsewhere, outsider } = members;
  const cards = await data().members(eventId, me.userId);
  const ids = cards.map((c) => c.userId);
  expect(ids).toContain(ok.userId);
  expect(await data().profile(eventId, me.userId, noConsent.userId)).toBeNull();
  for (const gone of [me, ghost, noConsent, left, elsewhere, outsider])
    expect(ids).not.toContain(gone.userId);
  const mine = texts(cards, ok.userId)!;
  expect(mine).toEqual(expect.arrayContaining(["甲：做数据可视化", "擅长 D3 做可视化"]));
  expect(mine).not.toContain("爬山");
  const rendered = await data().profile(eventId, me.userId, ok.userId);
  expect(rendered?.page?.facts.map((fact) => fact.text)).toEqual(
    expect.arrayContaining(["甲：做数据可视化", "擅长 D3 做可视化"]),
  );
  expect(rendered?.page?.facts.map((fact) => fact.text)).not.toContain("爬山");
  expect(rendered?.page?.layout.blocks.flatMap((block) => block.factIds)).not.toContain(ok.ids[2]);
  // 联系方式（访谈里说过）不在事实里，更不会进匹配卡
  expect(JSON.stringify(cards)).not.toMatch(/13800000000/);
}

async function eventScope() {
  const insider = await person("同场");
  const target = await person("乙");
  const stranger = await person("路人", { member: "none" });
  const d = data();
  expect(await d.members(eventId, stranger.userId)).toEqual([]);
  expect(await d.card(eventId, stranger.userId, target.userId)).toBeNull();
  expect(await d.profile(eventId, stranger.userId, target.userId)).toBeNull();
  const card = await d.card(eventId, insider.userId, target.userId);
  expect(card?.facts.map((f) => f.text)).toContain("擅长 D3 做可视化");
  const brief = await d.profile(eventId, insider.userId, target.userId);
  expect(brief).toMatchObject({ id: target.userId, name: "乙", tagline: "乙：做数据可视化" });
}

async function prepareFactPermissions() {
  const me = await person("读者二");
  const noCite = await person("丙", { extra: { aiUse: ["build", "match_rank"] } });
  const narrow = await person("丁", { extra: { audience: "owner" } });
  return { me, noCite, narrow };
}

async function factPermissions(members: Awaited<ReturnType<typeof prepareFactPermissions>>) {
  const { me, noCite, narrow } = members;
  const cards = await data().members(eventId, me.userId);
  expect(texts(cards, noCite.userId)).not.toContain("擅长 D3 做可视化");
  expect(texts(cards, narrow.userId)).not.toContain("擅长 D3 做可视化");
  const visible = await data().profile(eventId, me.userId, noCite.userId);
  expect(visible?.page?.facts.map((f) => f.text)).toContain("擅长 D3 做可视化");
  const summary = await data().profile(eventId, me.userId, noCite.userId, "about");
  expect(summary?.page?.facts.map((f) => f.block)).toEqual(["cover"]);
  const restricted = await data().profile(eventId, me.userId, narrow.userId);
  expect(restricted?.page?.facts.map((f) => f.text)).not.toContain("擅长 D3 做可视化");
}

async function citationRevoked() {
  const viewer = await person("读者甲");
  const author = await person("测试设计师");
  const readCard = () => data().card(eventId, viewer.userId, author.userId);
  const skill = author.ids[1]!;
  expect((await readCard())?.facts.map((item) => item.id)).toContain(skill);
  await db
    .update(facts)
    .set({ aiUse: ["build", "match_rank"] })
    .where(eq(facts.id, skill));
  const after = await readCard();
  expect(after?.facts.map((item) => item.id)).not.toContain(skill);
  expect(after?.facts.map((item) => item.id)).toContain(author.ids[0]);
  const own = await data().ownCard(eventId, author.userId);
  expect(own?.facts.map((item) => item.id)).not.toContain(skill);
  expect(own?.facts.map((item) => item.id)).toContain(author.ids[0]);
  expect(
    (await data().profile(eventId, viewer.userId, author.userId))?.page?.facts.map((f) => f.id),
  ).toContain(skill);
}

async function versionChanges() {
  const me = await person("读者三");
  const p = await person("戊");
  const skill = p.ids[1]!;
  await app.request(`${origin}/api/me/profile/facts/${skill}`, {
    method: "PATCH",
    headers: { "X-Test-User": p.userId, Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({
      data: { title: "D3", description: "改了的说法" },
      text: "改了的说法",
    }),
  });
  expect(texts(await data().members(eventId, me.userId), p.userId)).toContain("擅长 D3 做可视化");
  await post(p.userId, "/me/profile/facts/reject", { facts: [skill] });
  expect(texts(await data().members(eventId, me.userId), p.userId)).not.toContain(
    "擅长 D3 做可视化",
  );
  await db.update(consents).set({ revokedAt: new Date() }).where(eq(consents.userId, p.userId));
  expect((await data().members(eventId, me.userId)).map((c) => c.userId)).not.toContain(p.userId);
}

async function defaultConsent() {
  const me = await person("读者四");
  const fresh = await person("新人", { consent: "none" });
  const closed = await person("关过的", { consent: false });
  const ids = (await data().members(eventId, me.userId)).map((c) => c.userId);
  expect(ids).toContain(fresh.userId);
  expect(ids).not.toContain(closed.userId);
  // 关过的人再发布一次，也不会被默认打开
  expect((await post(closed.userId, "/me/profile/publish", {})).status).toBe(200);
  expect((await data().members(eventId, me.userId)).map((c) => c.userId)).not.toContain(
    closed.userId,
  );
}

async function ownCardPermissions() {
  const a = await person("己");
  const b = await person("庚", { publish: false });
  const c = await person("辛", { consent: false });
  const d = data();
  expect((await d.ownCard(eventId, a.userId))?.facts.length).toBeGreaterThan(0);
  expect(await d.ownCard(eventId, b.userId)).toBeNull();
  expect(await d.ownCard(eventId, c.userId)).toEqual({ eventId, userId: c.userId, facts: [] });
  expect(await d.card(eventId, c.userId, a.userId)).not.toBeNull();
  expect(await d.profile(eventId, c.userId, a.userId)).not.toBeNull();
  expect(await d.card(eventId, a.userId, c.userId)).toBeNull();
  expect(await d.card(eventId, b.userId, a.userId)).toBeNull();
  expect(await d.members(eventId, b.userId)).toEqual([]);
  expect(await d.profile(eventId, b.userId, a.userId)).toBeNull();
}

async function organizerRechecks() {
  const organizer = await person("已发布的主办人", { role: "organizer" });
  const author = await person("允许引用但不允许排序", {
    extra: { aiUse: ["build", "match_cite"] },
  });
  const d = data(),
    card = () => d.card(eventId, organizer.userId, author.userId),
    full = () => d.profile(eventId, organizer.userId, author.userId);
  expect((await card())?.facts.map((f) => f.id)).toEqual([author.ids[0]]);
  expect((await full())?.page?.facts.map((f) => f.id)).toContain(author.ids[1]);
  await createProfileApi(db).unpublish({ user_id: author.userId });
  expect(await card()).toBeNull();
  expect(await full()).toBeNull();
  expect(await d.ownCard(eventId, author.userId)).toBeNull();
  expect(await d.members(eventId, author.userId)).toEqual([]);
  expect(await d.profile(eventId, author.userId, organizer.userId)).toBeNull();
}

async function noContactTables() {
  for (const statement of roleStatements) await testDb.pg.exec(statement);
  const member = await person("无联系方式权限的读者");
  const target = await person("公开资料提供者");
  await testDb.pg.exec(`SET ROLE ${NO_CONTACTS_ROLE}`);
  try {
    const data = createDbMatchData(db);
    expect((await data.members(eventId, member.userId)).map((person) => person.userId)).toContain(
      target.userId,
    );
    expect(await data.ownCard(eventId, member.userId)).not.toBeNull();
    for (const table of CONTACT_TABLES) {
      await expect(testDb.pg.query(`SELECT 1 FROM ${table}`)).rejects.toThrow(/permission denied/);
    }
  } finally {
    await testDb.pg.exec("RESET ROLE");
  }
}

describe("推荐的真实成员数据（读库 + policy）", () => {
  describe("成员可见范围", () => {
    let members: Awaited<ReturnType<typeof prepareMembers>>;
    beforeAll(async () => {
      members = await prepareMembers();
    }, 60_000);
    it("读者只看到同场、已发布、同意推荐的人；看不到仅本人可见的事实", () =>
      authorizedMembers(members));
  });
  it("不是本场成员的读者什么都读不到；单个人的卡、简卡同样受限", eventScope);
  describe("事实引用范围", () => {
    let members: Awaited<ReturnType<typeof prepareFactPermissions>>;
    beforeAll(async () => {
      members = await prepareFactPermissions();
    }, 60_000);
    it("事实不允许 AI 引用、或受众收窄后，不进匹配卡", () => factPermissions(members));
  });
  it("收回引用授权立即生效，排序资格不再产生对应的推荐理由", citationRevoked);
  it("发布后改草稿不影响推荐用的版本；撤回立即生效；关闭推荐后整个人消失", versionChanges);
  it(
    "“允许用于推荐”默认开启：从没设过的人发布后就能被推荐；本人关过的，再发布也不替他打开",
    defaultConsent,
  );
  it("读者的发布版决定入口，关闭被推荐后仍能主动找人", ownCardPermissions);
  it("撤下发布后列表和旧卡都读不到，已发布的在场主办者也须复核授权", organizerRechecks);
  it("读不到联系方式的数据库账号下，推荐数据照常可读，联系方式表拒绝访问", noContactTables);
});
