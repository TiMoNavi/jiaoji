/* eslint-disable @typescript-eslint/no-explicit-any -- 测试里直接读 JSON 响应和工具返回，不逐个声明类型 */
import { randomUUID } from "node:crypto";
import { consents, users } from "@jiaoji/identity/db";
import { conversations, messages } from "@jiaoji/agent/db";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "@jiaoji/server";
import { createEventModule } from "./support/local/events";
import { MemorySessions, createMatchService } from "@jiaoji/match";
import { createDbMatchData } from "./support/local/match-data";
import { createProfileModule } from "./support/local/profile";
import { fakeChat } from "./support/fake-match-chat";

const origin = "https://jiaoji.test";
const at = (iso: string) => new Date(iso);

/** 活动结束后仍可做个人画像和使用广场。旧卡复看须重新核对双方资格。 */
let testDb: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
let app: ReturnType<typeof createApp>["app"];
let events: ReturnType<typeof createEventModule>;
let profile: ReturnType<typeof createProfileModule>;
let find: (userId: string, query: string, aboutMe?: string) => Promise<any>;
let now = at("2027-03-19T10:00:00+08:00");

beforeAll(async () => {
  testDb = await createTestDb();
  db = testDb.db as unknown as Db;
  const authenticate = async (request: Request) => request.headers.get("X-Test-User");
  events = createEventModule(db, authenticate, origin, { clock: () => now });
  profile = createProfileModule(db, authenticate, origin, {
    clock: () => now,
    defaultEvent: async (userId) => (await events.service.currentEventId(userId)) ?? null,
    eventContext: (eventId) => events.service.context(eventId),
  });
  app = createApp([events.register, profile.register]).app;
  const service = createMatchService({
    data: createDbMatchData(db),
    chat: fakeChat({ concepts: ["数据", "原型", "小程序", "检索", "范围"] }).chat,
    sessions: new MemorySessions(),
    resolveEvent: async (owner) => (await events.service.matchEventId(owner.userId)) ?? undefined,
    random: () => 0,
    now: () => now.getTime(),
  });
  find = (userId, query, aboutMe) =>
    service.find(
      { userId, conversationId: randomUUID() },
      { query, ...(aboutMe ? { about_me: aboutMe } : {}) },
    );
}, 60_000);
afterAll(async () => testDb?.pg.close());

const call = (userId: string | null, method: string, path: string, body?: unknown) =>
  app.request(`${origin}/api${path}`, {
    method,
    headers: {
      Origin: origin,
      "Content-Type": "application/json",
      ...(userId ? { "X-Test-User": userId } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
const json = async (res: Response) => (await res.json()) as any;

async function user(name: string) {
  const id = randomUUID();
  await db.insert(users).values({ id, displayName: name, handle: `u${id.slice(0, 8)}` });
  return id;
}

const tool = (name: string) => profile.tools.find((t) => t.definition.name === name)!;
async function quoteProfile(userId: string, said: string[]) {
  const conversationId = randomUUID();
  await db.insert(conversations).values({ id: conversationId, userId, module: "profile" });
  for (const [i, content] of said.entries())
    await db.insert(messages).values({
      conversationId,
      seq: i + 1,
      role: "user",
      content,
      createdAt: new Date(Date.now() + i * 1000),
    });
  return conversationId;
}

/** 一个人和 AI 聊：说了这些话，AI 把它们写进草稿；封面直接生效，“能给”由本人点“对” */
async function buildProfile(userId: string, cover: string, offer: string) {
  const conversationId = await quoteProfile(userId, [cover, offer]);
  const ctx = { emitUi: async () => randomUUID() };
  const result = (await tool("profile_propose").run(
    { userId, conversationId, turn: 1 },
    {
      ops: [
        {
          op: "add",
          origin: "said",
          block: "cover",
          value: { headline: cover },
          text: cover,
          quote: cover,
        },
        {
          op: "add",
          origin: "said",
          block: "offers",
          value: { title: "能给", description: offer },
          text: offer,
          quote: offer,
        },
      ],
    },
    ctx,
  )) as any;
  expect(result.rejected).toEqual([]);
  const ids = result.applied.map((a: any) => a.fact_id as string);
  expect(
    (await call(userId, "POST", "/me/profile/facts/confirm", { facts: [ids[1]] })).status,
  ).toBe(200);
  return { ids, conversationId };
}
const publish = async (userId: string) =>
  expect((await call(userId, "POST", "/me/profile/publish", {})).status).toBe(200);
const members = (viewer: string, eventId: string) => createDbMatchData(db).members(eventId, viewer);
const factsOf = async (viewer: string, eventId: string, target: string) =>
  (await members(viewer, eventId))
    .find((card) => card.userId === target)
    ?.facts.map((f) => f.text) ?? [];

async function publishEvent() {
  const A = await user("A 主办方");
  const draft = await json(
    await call(A, "POST", "/events", {
      title: "城市数据黑客松",
      description: "周末用公开数据做点能跑的东西",
      starts_at: "2027-03-20T09:00:00+08:00",
      ends_at: "2027-03-21T18:00:00+08:00",
      location: "杭州",
      kind: "hackathon",
      audience: "会写代码或做设计的人",
    }),
  );
  const published = await json(await call(A, "POST", `/events/${draft.id}/publish`));
  const code: string = published.code;
  expect(code).toMatch(/^[A-Z0-9]{6}$/);
  // 海报和分享页读的就是这份公开信息；面向人群不对外展示
  const page = await json(await call(null, "GET", `/invites/${code}`));
  expect(page.info.title).toBe("城市数据黑客松");
  expect(JSON.stringify(page)).not.toContain("会写代码或做设计的人");
  return { A, draft, code };
}

async function joinWithPublishedPage(code: string, eventId: string, participants: string[]) {
  // 先有一份全局画像，再加入活动。切换活动镜头不能让原有画像内容消失。
  const F = await user("F");
  const existing = await buildProfile(F, "已经完成的个人介绍", "可以帮忙做数据可视化");
  await publish(F);
  const beforePage = await profile.service.published(F);
  const beforeJoin = await json(await call(F, "GET", "/me/profile/draft"));
  const beforeFacts = beforeJoin.profile.facts.map((fact: any) => fact.text);
  for (const who of participants)
    expect(await json(await call(who, "POST", `/invites/${code}/join`))).toEqual({
      state: "active",
    });
  expect(await json(await call(F, "POST", `/invites/${code}/join`))).toEqual({ state: "active" });
  const afterJoin = await json(await call(F, "GET", "/me/profile/draft"));
  expect(afterJoin.event).toMatchObject({ id: eventId, title: "城市数据黑客松" });
  expect(afterJoin.profile.facts.map((fact: any) => fact.text)).toEqual(beforeFacts);
  expect(afterJoin.profile.facts.map((fact: any) => fact.id)).toEqual(existing.ids);
  expect(beforeJoin.profile_progress).toMatchObject({
    done: beforeJoin.checklist.done,
    total: beforeJoin.checklist.total,
  });
  expect(afterJoin.profile_progress).toEqual(beforeJoin.profile_progress);
  expect(afterJoin.profile.layout).toEqual(beforeJoin.profile.layout);
  expect(await profile.service.published(F)).toEqual(beforePage);
  return { F, existing };
}

async function joinEvent() {
  const { A, draft, code } = await publishEvent();
  const [B, C, D, E] = (await Promise.all(["B", "C", "D", "E"].map((name) => user(name)))) as [
    string,
    string,
    string,
    string,
  ];
  const { F, existing } = await joinWithPublishedPage(code, draft.id, [B, C, D, E]);
  expect(await createDbMatchData(db).profile(draft.id, B, F)).toBeNull();
  Object.assign(state, { A, B, C, D, E, code, eventId: draft.id as string });

  // 画像带着这场活动的信息（镜头）
  const view = await json(await call(B, "GET", "/me/profile/draft"));
  expect(view.event).toMatchObject({ id: state.eventId, title: "城市数据黑客松" });
  expect(view.lens).toBe("hackathon");

  for (const [who, cover, offer] of [
    [B, "做数据可视化的设计师", "用 D3 把公开数据做成能点的原型"],
    [C, "后端工程师，做过检索服务", "能搭 Postgres 全文检索服务"],
    [D, "产品经理，偏教育方向", "能把需求拆成两天能做完的范围"],
  ] as const) {
    await buildProfile(who, cover, offer);
    await publish(who);
  }
  const memberPage = await createDbMatchData(db).profile(draft.id, B, F);
  expect(memberPage?.page?.facts.map((f) => f.id)).toEqual(existing.ids);
}

async function updateDraft(B: string) {
  // B 在界面里改封面和“能给”（草稿），还没发布
  const draft = await json(await call(B, "GET", "/me/profile/draft"));
  const cover = draft.profile.facts.find((f: any) => f.block === "cover");
  const offer = draft.profile.facts.find((f: any) => f.block === "offers");
  await call(B, "PATCH", `/me/profile/facts/${cover.id}`, {
    data: { headline: "做城市数据叙事的设计师" },
    text: "做城市数据叙事的设计师",
  });
  await call(B, "PATCH", `/me/profile/facts/${offer.id}`, {
    data: { title: "能给", description: "把杂乱数据讲成故事，做可演示原型" },
    text: "把杂乱数据讲成故事，做可演示原型",
  });
}

async function publishRevision() {
  const { B, C, D, E, eventId } = state;
  const before = ["做数据可视化的设计师", "用 D3 把公开数据做成能点的原型"];
  expect(await factsOf(C, eventId, B)).toEqual(expect.arrayContaining(before));

  await updateDraft(B);

  const data = createDbMatchData(db);
  expect(await data.ownCard(eventId, E)).toBeNull();
  expect(await data.members(eventId, E)).toEqual([]);
  expect(await data.profile(eventId, E, B)).toBeNull();
  for (const viewer of [C, D]) {
    const result = await find(
      viewer,
      "我想找一个懂数据可视化、能做原型的人",
      viewer === D ? "我做产品设计" : undefined,
    );
    expect(result.status).not.toBe("clarify");
    expect(result.people.map((p: any) => p.id)).toContain(B);
    expect(await factsOf(viewer, eventId, B)).toEqual(expect.arrayContaining(before));
    expect(await factsOf(viewer, eventId, B)).not.toContain("做城市数据叙事的设计师");
  }

  // B 重新发布：之后读到的才是新版本
  await publish(B);
  const after = await factsOf(D, eventId, B);
  expect(after).toEqual(
    expect.arrayContaining(["做城市数据叙事的设计师", "把杂乱数据讲成故事，做可演示原型"]),
  );
  expect(after).not.toContain("做数据可视化的设计师");
  state.card = await data.card(eventId, C, B);
  expect(state.card?.facts.map((f) => f.text)).toEqual(expect.arrayContaining(after));
}

async function plazaDuringEvent() {
  const { C, D, eventId } = state;
  const stranger = await user("路人");
  expect(
    (
      await call(C, "POST", `/events/${eventId}/posts`, {
        body: "大家好，我是 C，在找做前端的搭档",
      })
    ).status,
  ).toBe(201);
  expect(
    (await call(D, "POST", `/events/${eventId}/posts`, { body: "D：想要一起做教育方向的" })).status,
  ).toBe(201);
  expect(
    (await call(stranger, "POST", `/events/${eventId}/posts`, { body: "我不在活动里" })).status,
  ).toBeGreaterThanOrEqual(400);
}

async function endEvent() {
  const { A, B, code, eventId } = state;
  now = at("2027-03-20T15:00:00+08:00");
  expect((await call(A, "POST", `/events/${eventId}/end`)).status).toBe(200);
  now = at("2027-03-20T15:30:00+08:00");

  const late = await user("迟到的 F");
  const refused = await call(late, "POST", `/invites/${code}/join`);
  expect(refused.status).toBe(410);
  expect((await call(late, "GET", "/events")).status).toBe(200);
  expect((await json(await call(late, "GET", "/events"))).joined).toEqual([]);
  // 已经是成员的人再点“加入”：不报错，状态不变
  expect(await json(await call(B, "POST", `/invites/${code}/join`))).toEqual({ state: "active" });
  // 退出了的人也回不来
  await call(state.D, "POST", `/events/${eventId}/leave`);
  expect((await call(state.D, "POST", `/invites/${code}/join`)).status).toBe(410);
  Object.assign(state, { late });
}

async function profileAfterEnd() {
  const { E, late } = state;
  // E 是这场活动的成员，但之前没做过画像；late 压根没加入
  for (const who of [E, late]) {
    const view = await json(await call(who, "GET", "/me/profile/draft"));
    expect(view.event).toBeNull();
    expect(view.lens).not.toBe("hackathon");
  }
  await buildProfile(E, "前端学生，做过小程序", "一周内能做出可点的小程序原型");
  await publish(E);
  const mine = await json(await call(E, "GET", "/me/profile/draft"));
  expect(mine.event).toBeNull();
  expect(mine.published_no).toBe(1);
}

async function recheckAfterEnd() {
  const { B, C, D, E, late, eventId } = state;
  const data = createDbMatchData(db);
  expect(await data.card(eventId, C, B)).toEqual(state.card);
  expect((await data.profile(eventId, C, B))?.page?.facts.map((item) => item.text)).toContain(
    "做城市数据叙事的设计师",
  );
  expect(await data.card(eventId, D, B)).toBeNull();
  expect((await data.ownCard(eventId, E))?.facts.map((f) => f.text)).toContain(
    "一周内能做出可点的小程序原型",
  );
  // 没加入过活动的人：没有本场可找
  await expect(find(late, "想找懂数据可视化的人")).rejects.toThrow();
  expect(await members(late, eventId)).toEqual([]);
  // 关了“允许用于推荐”的人，结束之后也不会被推荐
  await db.update(consents).set({ revokedAt: now }).where(eq(consents.userId, B));
  expect((await members(C, eventId)).map((c) => c.userId)).not.toContain(B);
  expect(await data.card(eventId, C, B)).toBeNull();
  expect(await data.profile(eventId, C, B)).toBeNull();
}

async function plazaAfterEnd() {
  const { C, E, late, eventId } = state;
  const post = await call(C, "POST", `/events/${eventId}/posts`, {
    body: "活动结束了，谢谢大家，之后继续聊",
  });
  expect(post.status).toBe(201);
  const id = (await json(post)).id as string;
  expect(
    (await call(E, "POST", `/events/${eventId}/posts/${id}/comments`, { body: "下次再约" })).status,
  ).toBe(201);
  expect((await call(E, "POST", `/events/${eventId}/posts/${id}/like`)).status).toBeLessThan(300);
  expect(
    (await call(late, "POST", `/events/${eventId}/posts`, { body: "我没加入过" })).status,
  ).toBeGreaterThanOrEqual(400);
  const list = await json(await call(E, "GET", `/events/${eventId}/posts`));
  expect(list.items.length).toBeGreaterThanOrEqual(3);
}

describe("活动的完整生命周期", { timeout: 30_000 }, () => {
  it("A 建活动、发布、拿邀请码；BCDE 凭码加入；各自做带活动镜头的画像", joinEvent);
  it("更新中已发布的 C、D 仍看原版本，E 未发布不能用推荐，B 发布后才显示修改", publishRevision);
  it("活动期间：成员在广场发帖；不是成员的人发不了", plazaDuringEvent);
  it("A 提前结束活动；再有人想加入不行，已经在里面的人不受影响", endEvent);
  it("活动结束后做画像：照样能做，但不再带这场活动的信息", profileAfterEnd);
  it("活动结束后复查本人曾见的人物卡，离场和撤回授权都立即失效", recheckAfterEnd);
  it("活动结束后广场照样能发帖、评论；非成员依旧不行", plazaAfterEnd);
});

/** 各步骤共用的人和活动（按顺序执行） */
const state = {} as {
  A: string;
  B: string;
  C: string;
  D: string;
  E: string;
  late: string;
  code: string;
  eventId: string;
  card: Awaited<ReturnType<ReturnType<typeof createDbMatchData>["card"]>>;
};
