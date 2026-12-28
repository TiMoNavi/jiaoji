import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { createTestDb } from "@jiaoji/db/testing";
import type { Db } from "@jiaoji/db";
import { matchPersonCard, ProposeInput } from "@jiaoji/schema";
import { createProfileApi } from "../src/public";
import { facts, publications } from "../src/db";
import { createFact, everyone, pair, sample } from "./visibility-fixture";

let storage: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  storage = await createTestDb();
  db = storage.db as unknown as Db;
}, 60_000);
afterAll(async () => storage?.pg.close());

const original = "我画了校园地图，负责路线标注。";
const text = "负责路线标注";

async function setup() {
  const room = sample(db);
  const user_id = room.member();
  const cover = await createFact(room.service, user_id);
  const fact_id = await createFact(room.service, user_id, "experience", original);
  await room.service.userEdit(user_id, fact_id, {
    data: { title: "地图志愿者", details: [original] },
  });
  const view = await room.service.view(user_id);
  const { draft_version } = view;
  const rev = view.profile.facts.find((fact) => fact.id === fact_id)!.rev;
  const summary = { fact_id, rev, text };
  const body = { draft_version, request_id: randomUUID(), confirmed_summaries: [summary] };
  const query = { user_id, draft_version, fact_ids: [fact_id] };
  return { room, user_id, cover, fact_id, rev, summary, body, query };
}

it.each([true, false])("勾选短句 %s，切换到同版号的另一账号也不能代为发布", async (selected) => {
  const previous = await setup();
  const { room, user_id, body, fact_id } = await setup();
  const { draft_version } = previous.body;
  expect(body.draft_version).toBe(draft_version);
  const read = vi.spyOn(room.service, "forEvent");
  const preview = selected ? previous.body : { draft_version };
  for (const owner_id of [previous.user_id, null, "", "bad", 42, {}]) {
    const response = await room.publish(user_id, { ...preview, owner_id, public_page: true });
    expect(response.status).toBe(owner_id === previous.user_id ? 409 : 422);
    expect(await response.text()).toContain("重新打开");
  }
  expect(read).not.toHaveBeenCalled();
  expect(room.count.default).toBe(0);
  expect(await room.service.published(user_id)).toBeNull();
  expect(await previous.room.service.published(previous.user_id)).toBeNull();
  expect(await db.select().from(publications).where(eq(publications.userId, user_id))).toEqual([]);
  const current = selected ? body : { draft_version };
  const response = await room.publish(user_id, { ...current, owner_id: user_id });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ owner_id: user_id, pub_no: 1 });
  const page = await room.service.published(user_id);
  expect(page?.facts.find((fact) => fact.id === fact_id)?.cardSummary).toBe(
    selected ? text : undefined,
  );
});

it("短句仅在当次勾选后进入发布快照，不改事实、草稿、完整原文、外部分享或下次选择", async () => {
  const { room, user_id, fact_id, rev, body, query } = await setup();
  const result = await room.api.storySources(query);
  expect(result).toEqual({
    draft_version: body.draft_version,
    items: [{ fact_id, rev, text: original }],
  });
  const publish = () => room.publish(user_id, { ...body, public_page: true });
  for (let attempt = 0; attempt < 2; attempt++) {
    const released = await (await publish()).json();
    expect(released).toMatchObject({
      pub_no: 1,
      public_profile: expect.any(Object),
      profile: expect.any(Object),
    });
    expect(JSON.stringify(released)).not.toContain("cardSummary");
  }
  const page = await room.service.published(user_id);
  expect(page?.facts.find((f) => f.id === fact_id)).toMatchObject({
    text: original,
    cardSummary: text,
  });
  expect(matchPersonCard(page!, []).timeline).toMatchObject([
    { title: "地图志愿者", detail: text },
  ]);
  const [fact] = await db.select().from(facts).where(eq(facts.id, fact_id));
  expect(fact).toMatchObject({ text: original, rev });
  expect(JSON.stringify(fact)).not.toContain("cardSummary");
  expect((await room.publish(user_id, { draft_version: body.draft_version })).ok).toBe(true);
  expect(JSON.stringify(await room.service.published(user_id))).not.toContain("cardSummary");
});

it("同一请求不能改变选中的短句，权限收紧后不能重放或恢复旧短句", async () => {
  const { room, user_id, fact_id, body, summary } = await setup();
  expect((await room.publish(user_id, body)).ok).toBe(true);
  for (const confirmed_summaries of [[], [{ ...summary, text: "我画了校园地图" }]])
    expect((await room.publish(user_id, { ...body, confirmed_summaries })).status).toBe(409);
  await room.service.userEdit(user_id, fact_id, { aiUse: ["build"] });
  expect((await room.publish(user_id, body)).status).toBe(409);
  await room.service.userEdit(user_id, fact_id, { aiUse: ["build", "match_cite"] });
  const page = await room.service.published(user_id);
  expect(JSON.stringify(page)).not.toContain("cardSummary");
  expect(await db.select().from(publications).where(eq(publications.userId, user_id))).toHaveLength(
    1,
  );
});

it("拒绝直接提交新增、错人、错版、重复、过长、无原文或错角色的短句", async () => {
  const { room, user_id, cover, summary, body } = await setup();
  const wrong = await setup();
  const altered = [
    { ...summary, text: "画地图获奖" },
    { ...summary, text: "路线标注" },
    { ...summary, text: "🌱".repeat(21) },
    { ...summary, rev: summary.rev + 1 },
    { ...summary, fact_id: cover },
    wrong.summary,
  ];
  for (const choice of altered)
    expect((await room.publish(user_id, { ...body, confirmed_summaries: [choice] })).ok).toBe(
      false,
    );
  expect((await room.publish(user_id, { ...body, draft_version: undefined })).status).toBe(422);
  expect(
    (await room.publish(user_id, { ...body, confirmed_summaries: [summary, summary] })).status,
  ).toBe(422);
  expect((await room.publish(user_id, { ...body, draft_version: 0 })).status).toBe(409);
  expect(await room.service.published(user_id)).toBeNull();
});

it("取材时核对本人、版号和经历类型，拒绝注销中的账号和隐藏栏目", async () => {
  const { room, cover, query, user_id } = await setup();
  const read = (change: Partial<typeof query>) => room.api.storySources({ ...query, ...change });
  await expect(read({ user_id: room.member() })).rejects.toThrow();
  await expect(read({ draft_version: 0 })).rejects.toThrow();
  await expect(read({ fact_ids: [cover] })).rejects.toThrow();
  room.deleted.add(user_id);
  await expect(read({})).rejects.toThrow();
  room.deleted.clear();
  const view = await room.service.view(user_id);
  const block_id = view.profile.layout.blocks.find((node) => node.type === "experience")!.id;
  const input = ProposeInput.parse({ ops: [{ op: "set_block", block_id, hidden: true }] });
  await room.service.propose(user_id, input, { actor: "user" });
  await expect(
    read({ draft_version: (await room.service.view(user_id)).draft_version }),
  ).rejects.toThrow();
});

it.each([
  { reason: "待本人确认的经历", patch: { status: "draft" } },
  { reason: "仅本人可见的经历", patch: { audience: "owner" as const } },
  { reason: "未授权推荐引用的经历", patch: { aiUse: ["build"] } },
  { reason: "未授权撰写的经历", patch: { aiUse: ["match_cite"] } },
  { reason: "未指定场次时读取限定活动的经历", patch: { eventId: everyone } },
  { reason: "用于说明能提供什么的记录", patch: { role: "offer" } },
  { reason: "包含联系方式的经历", patch: { text: "微信号 sample789" } },
])("经历取材拒绝$reason", async ({ patch }) => {
  const fresh = await setup();
  await db.update(facts).set(patch).where(eq(facts.id, fresh.fact_id));
  await expect(fresh.room.api.storySources(fresh.query)).rejects.toThrow();
});

it("指定活动必须还在场且未结束", async () => {
  const { room, query } = await setup();
  const event = { id: everyone, ended: false, admission_id: randomUUID() };
  const api = createProfileApi(db, {
    identity: room.identity,
    page: async () => null,
    signups: {
      ...room.signups,
      standing: async () => ({
        standing: {
          event,
          role: "member",
          participant: true,
          onsite: true,
        },
      }),
    },
  });
  const fetch = () => api.storySources({ ...query, event_id: everyone });
  expect((await fetch()).items).toHaveLength(1);
  event.ended = true;
  await expect(fetch()).rejects.toThrow();
});

it("推荐只交付合格读者可见的发布版署名，账号改名不影响旧版，旧快照和联系方式不可回退", async () => {
  const { room, user_id, read, unlock } = await pair(db);
  room.names.set(user_id, "改名尚未发布");
  expect((await read()).people).toEqual([]);
  await unlock();
  expect((await read()).people[0]?.display_name).toBe("顾岚");
  for (const pageData of [
    null,
    { owner: { displayName: "VX:demo789" } },
    { owner: { displayName: "光".repeat(41) } },
  ]) {
    await db.update(publications).set({ pageData }).where(eq(publications.userId, user_id));
    expect((await read()).people[0]).not.toHaveProperty("display_name");
  }
});
