import { randomUUID } from "node:crypto";
import { beforeAll, afterAll, it, expect } from "vitest";
import { eq } from "drizzle-orm";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { PROFILE_INTERNAL, ProposeInput, newFactId } from "@jiaoji/schema";
import { createProfileApi } from "../src/public";
import { facts, layouts, profileHeads, publications } from "../src/db";
import {
  sample,
  createFact,
  coverText,
  everyone,
  otherRoom,
  interestText,
  pair,
} from "./visibility-fixture";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60000);
afterAll(async () => memory?.pg.close());

it("未发布、只有草稿及撤下发布都不返回他人证据，关闭被推荐仍能主动查看", async () => {
  const { room, user_id, viewer_id, read, page } = await pair(db);
  const locked = { viewer_published: false, viewer_consented: false, people: [] };
  expect(await read()).toEqual(locked);
  expect(await page()).toEqual({ page: null });
  await createFact(room.service, viewer_id);
  expect(await read()).toEqual(locked);
  room.revoked.add(viewer_id);
  await room.service.publish(viewer_id);
  const available = await read();
  expect(available).toMatchObject({
    viewer_published: true,
    viewer_pub_no: 1,
    viewer_consented: false,
    people: [{ user_id, pub_no: 1 }],
  });
  expect(PROFILE_INTERNAL.matchEvidence.output.parse(available)).toEqual(available);
  expect((await page()).page?.meta.view).toBe("event");
  await room.api.unpublish({ user_id: viewer_id });
  expect(await read()).toEqual(locked);
  expect(await page()).toEqual({ page: null });
});

it("候选关闭授权立即失去旧卡及详情，保留本人和同场主页。重新发布不重开开关", async () => {
  const { room, user_id, viewer_id, read, page, unlock } = await pair(db);
  await unlock();
  expect((await read()).people).toHaveLength(1);
  room.revoked.add(user_id);
  expect((await read()).people).toEqual([]);
  expect(await page()).toEqual({ page: null });
  expect((await room.page(viewer_id, user_id)).status).toBe(200);
  expect((await room.page(user_id, user_id)).status).toBe(200);
  await room.service.publish(user_id);
  expect((await read()).people).toEqual([]);
  room.revoked.delete(user_id);
  expect((await read()).people).toHaveLength(1);
  expect(await page()).toEqual({ page: null });
  expect((await page(2)).page?.meta.publishedNo).toBe(2);
  await room.api.unpublish({ user_id });
  expect((await read()).people).toEqual([]);
  expect(await page(2)).toEqual({ page: null });
  expect((await room.page(viewer_id, user_id)).status).toBe(404);
});

it("只排序、可引用、仅展示三种选择彼此独立，旧卡最多查看同场授权页面", async () => {
  const { room, user_id, cover, interest, read, page, unlock } = await pair(db);
  await unlock();
  expect(
    (await room.edit(user_id, interest, { audience: "owner", aiUse: ["match_rank"] })).status,
  ).toBe(200);
  await room.edit(user_id, cover, { aiUse: ["match_cite"] });
  const [item] = (await read()).people;
  expect(item?.rank).toEqual([
    { id: interest, role: "interest", block: "interests", text: interestText },
  ]);
  expect(item?.cite).toEqual([{ id: cover, role: "identity", block: "cover", text: coverText }]);
  const profile = (await page()).page;
  expect(JSON.stringify(profile)).not.toContain(interestText);
  expect(profile?.layout.blocks.map((block) => block.type)).not.toContain("contact");
  expect(profile?.facts[0]!.source.kind).toBe("withheld");
  await room.edit(user_id, cover, { aiUse: ["build"] });
  expect((await read()).people).toEqual([]);
  expect(await page()).toEqual({ page: null });
});

it("按当前活动和账号状态复验，旧卡不复用之前在场或活跃的结果", async () => {
  const { room, user_id, viewer_id, read, page, unlock } = await pair(db);
  await unlock();
  const pairIds = { event_id: otherRoom, viewer_id, ids: [user_id] };
  expect((await room.api.matchEvidence(pairIds)).people).toEqual([]);
  for (const id of [user_id, viewer_id]) {
    room.members.delete(id);
    expect((await read()).people).toEqual([]);
    expect(await page()).toEqual({ page: null });
    room.members.add(id);
    room.deleted.add(id);
    expect((await read()).people).toEqual([]);
    expect(await page()).toEqual({ page: null });
    room.deleted.delete(id);
  }
});

it("隐藏栏目、未确认供给和同场需要不能进入推荐理由，撤掉最后的证据后旧卡失效", async () => {
  const { room, user_id, cover, read, page, unlock } = await pair(db);
  await unlock();
  const draft = await room.service.view(user_id);
  const block_id = draft.profile.layout.blocks.find((node) => node.type === "interests")!.id;
  const input = ProposeInput.parse({
    ops: [
      { op: "set_block", block_id, hidden: true },
      {
        op: "add",
        block: "seeking",
        value: { title: "本场求搭档" },
        text: "本场求搭档",
        origin: "said",
        quote: "本场求搭档",
      },
      {
        op: "add",
        block: "offers",
        value: { title: "能帮大家画地图" },
        text: "能帮大家画地图",
        origin: "inferred",
      },
    ],
  });
  await room.service.propose(user_id, input, {
    actor: "ai",
    userTexts: async () => ["本场求搭档"],
  });
  await room.service.publish(user_id);
  const evidence = await read();
  expect(evidence.people[0]?.cite.map((entry) => entry.id)).toEqual([cover]);
  expect(JSON.stringify([evidence, await page(2)])).not.toMatch(
    /本场求搭档|能帮大家画地图|周六常玩飞盘/,
  );
  await room.service.reject(user_id, [cover]);
  expect((await read()).people).toHaveLength(0);
  expect(await page(2)).toEqual({ page: null });
});

async function releasedPeople(ids: string[]) {
  const records = ids.map((userId) => ({ userId, id: newFactId() }));
  const scope = "global";
  await db.insert(facts).values(
    records.map(({ userId, id }) => ({
      userId,
      id,
      role: "interest",
      blockType: "interests",
      text: interestText,
      data: { title: "飞盘" },
      status: "confirmed",
      sourceKind: "user_edit",
    })),
  );
  await db.insert(layouts).values(
    records.map(({ userId, id }) => ({
      userId,
      scope,
      rev: 1,
      template: "manual",
      theme: {},
      actor: "user",
      tree: [{ id: "b_abcdef", type: "interests", factIds: [id] }],
    })),
  );
  await db.insert(publications).values(
    records.map(({ userId, id }) => ({
      userId,
      scope,
      pubNo: 1,
      layoutRev: 1,
      factRevs: { [id]: 1 },
    })),
  );
  await db
    .insert(profileHeads)
    .values(ids.map((userId) => ({ userId, scope, publishedPubNo: 1, draftLayoutRev: 1 })));
}

it("300 人批处理只向每个归属接口请求一批，重复编号不会重复出现，排除他场事实和历史联系方式", async () => {
  const room = sample(db);
  const ids = Array.from({ length: 300 }, () => room.member());
  const viewer_id = room.member();
  await releasedPeople([...ids, viewer_id]);
  const revisions = consentVersions(room);
  for (const [index, id] of ids.entries()) {
    room.consented.add(id);
    revisions[id] = index.toString(16).padStart(64, "0");
  }
  const read = () =>
    room.api.matchEvidence({ event_id: everyone, viewer_id, ids: [...ids, ...ids, randomUUID()] });
  const result = await read();
  expect(result.people.map((p) => p.user_id).sort()).toEqual([...ids].sort());
  expect(result.people.every((p) => p.consent_revision === revisions[p.user_id])).toBe(true);
  expect(room.count).toMatchObject({ active: 1, cards: 1, match: 1 });
  await db.update(facts).set({ eventId: otherRoom }).where(eq(facts.userId, ids[0]!));
  await db
    .update(facts)
    .set({ text: "样例联系 test@example.test" })
    .where(eq(facts.userId, ids[1]!));
  const rechecked = await read();
  expect(rechecked.people).toHaveLength(298);
  expect(JSON.stringify(rechecked)).not.toContain("@example.test");
}, 30000);

it("读取旧卡中途本人收紧一条事实，即使另有依据也不能沿用收紧前的页面", async () => {
  const { room, user_id, viewer_id, interest, unlock, page } = await pair(db);
  await unlock();
  const api = createProfileApi(db, {
    identity: room.identity,
    signups: room.signups,
    page: async (id) => {
      const old = await room.service.published(id);
      await room.service.userEdit(id, interest, { audience: "owner" });
      return old;
    },
  });
  const response = await api.matchPage({ event_id: everyone, viewer_id, user_id, pub_no: 1 });
  expect(response.page).toBeNull();
  const latest = await page();
  expect(latest.page?.facts.map((f) => f.text)).toEqual([coverText]);
});

function consentVersions(room: ReturnType<typeof sample>) {
  const revisions: Record<string, string> = {};
  const original = room.identity.matchConsented;
  room.identity.matchConsented = async (input) => ({
    ...(await original(input)),
    revisions: { ...revisions },
  });
  return revisions;
}

it("候选人重开推荐仅改变授权版本，读者关闭被推荐也会带本人当前发布号", async () => {
  const { room, user_id, viewer_id, unlock, read, page } = await pair(db);
  room.revoked.add(viewer_id);
  const revisions = consentVersions(room);
  revisions[user_id] = "a".repeat(64);
  await unlock();
  const first = await read();
  expect(first).toMatchObject({
    viewer_published: true,
    viewer_pub_no: 1,
    viewer_consented: false,
    people: [{ user_id, pub_no: 1, consent_revision: revisions[user_id] }],
  });
  expect(JSON.stringify(first.people[0]!.cite)).not.toContain(revisions[user_id]);
  room.revoked.add(user_id);
  expect((await read()).people).toEqual([]);
  room.revoked.delete(user_id);
  revisions[user_id] = "b".repeat(64);
  await room.service.publish(viewer_id);
  const next = await read();
  expect(next).toMatchObject({
    viewer_published: true,
    viewer_pub_no: 2,
    viewer_consented: false,
    people: [{ user_id, pub_no: 1, consent_revision: revisions[user_id] }],
  });
  expect(next.people[0]?.cite).toEqual(first.people[0]?.cite);
  expect(JSON.stringify(await page())).not.toContain("consent_revision");
  await room.api.unpublish({ user_id: viewer_id });
  expect(await read()).not.toHaveProperty("viewer_pub_no");
});

it("完整授权批次缺目标标记时不沿用旧数据，完全不带标记的早期替身仍可用", async () => {
  const { room, user_id, read, unlock } = await pair(db);
  await unlock();
  expect((await read()).people[0]).not.toHaveProperty("consent_revision");
  const revisions = consentVersions(room);
  expect((await read()).people).toEqual([]);
  revisions[user_id] = "a".repeat(64);
  expect((await read()).people).toHaveLength(1);
});

it.each(["viewer", "candidate"])(
  "读取主页期间 %s 版本已变，先关再开也不交付旧页",
  async (change) => {
    const { room, user_id, viewer_id, unlock } = await pair(db);
    await unlock();
    const revisions = consentVersions(room);
    revisions[user_id] = "a".repeat(64);
    const api = createProfileApi(db, {
      identity: room.identity,
      signups: room.signups,
      page: async (id) => {
        const page = await room.service.published(id);
        if (change === "viewer") await room.service.publish(viewer_id);
        else revisions[user_id] = "b".repeat(64);
        return page;
      },
    });
    const result = await api.matchPage({ event_id: everyone, viewer_id, user_id, pub_no: 1 });
    expect(result.page).toBeNull();
  },
);
