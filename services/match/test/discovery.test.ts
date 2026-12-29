import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createApp } from "@jiaoji/server";
import { createDiscoveryModule } from "../src/discovery/routes";
import { createTestDb } from "@jiaoji/db/testing";
import { DiscoveryFeed, type DiscoveryPerson } from "@jiaoji/schema";
import { afterAll, beforeAll, expect, it } from "vitest";
import { sample } from "./fixtures/discovery";
import { needs } from "./fixtures/evidence-input";

let database: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  database = await createTestDb();
  db = database.db as unknown as Db;
}, 60_000);
afterAll(async () => {
  await database.pg.close();
});

function person(feed: DiscoveryFeed): DiscoveryPerson {
  const item = feed.items.find((row) => row.kind === "person");
  if (item?.kind !== "person") throw new Error("缺少人物");
  return item.person;
}

it.each(["未发布", "快填", "只有草稿", "已撤回"])(
  "%s 时连补位卡片也不返回，不读缓存或队伍",
  async () => {
    const { s, discover, team, claim, cache, sources, evidence } = sample(db);
    s.published = false;
    for (const load of [discover, team])
      await expect(load()).rejects.toMatchObject({
        code: "forbidden",
        message: expect.stringContaining("画像"),
      });
    for (const read of [
      claim,
      cache.read,
      sources.activities.cards,
      sources.activities.teamContext,
      evidence,
    ])
      expect(read).not.toHaveBeenCalled();
  },
);

it("发现只交付白名单字段，双向命中，按本次入场、版本和推荐号追溯", async () => {
  const { discover, s, journal, service, claim } = sample(db);
  const feed = DiscoveryFeed.parse(await discover());
  const shown = person(feed);
  expect(shown).toMatchObject({ id: s.target, display_name: "乔木", kind: "mutual" });
  expect(shown.reason).toContain("路线图");
  expect(JSON.stringify(feed)).not.toMatch(
    /source_version|admission|校准室内定位|把误差记录|priority|snapshot|fact_ids/,
  );
  const row = await journal.read(s.actor, s.eventId, shown.recommendation_id);
  expect(row).toMatchObject({ viewerAdmissionId: s.members[0]!.admission_id, phaseVersion: 2 });
  expect(claim).toHaveBeenCalledTimes(1);
  const valid = () =>
    service.source({
      user_id: s.actor,
      event_id: s.eventId,
      target_id: s.target,
      recommendation_id: shown.recommendation_id,
    });
  expect(await valid()).toMatchObject({ available: true, proof: expect.any(Object) });
  expect(
    await service.source({
      user_id: s.actor,
      event_id: s.eventId,
      target_id: randomUUID(),
      recommendation_id: shown.recommendation_id,
    }),
  ).toEqual({ available: false, proof: null });
  s.other.pub_no++;
  expect(await valid()).toEqual({ available: false, proof: null });
});

it("他人私密意向只影响排序，本人不接受推荐仍可主动读", async () => {
  const { s, discover, claim } = sample(db);
  s.needs.set(s.target, needs("把误差记录画成路线图", true));
  const first = person(await discover());
  expect(claim.mock.calls[0]?.[0].candidates[0]?.tier).toBe(3);
  expect(first.kind).toBe("help");
  expect(JSON.stringify(first)).not.toMatch(/路线图|对方也|私密|误差记录/);
  s.consented = false;
  expect(person(await discover()).kind).toBe("help");
});

it("撤回、跨场、未授权人不被展示；轮次变化或下架时中断旧响应", async () => {
  const { s, discover, claim } = sample(db);
  s.people = [s.me];
  expect((await discover()).items.every((x) => x.kind !== "person")).toBe(true);
  s.people.push(s.other);
  claim.mockImplementationOnce(async () => {
    s.members[1]!.admission_id = randomUUID();
    return { ids: [s.target], unavailable: false };
  });
  expect((await discover()).items.every((x) => x.kind !== "person")).toBe(true);
  claim.mockImplementationOnce(async () => {
    s.event.phase_version = 3;
    return { ids: [s.target], unavailable: false };
  });
  await expect(discover()).rejects.toMatchObject({ code: "conflict" });
});

it("本队缺口单独核对，满员或权限变动后不能沿用缓存", async () => {
  const { s, team, service, sources } = sample(db);
  s.needs.delete(s.actor);
  const card = person(await team());
  const source = () =>
    service.source({
      user_id: s.actor,
      event_id: s.eventId,
      target_id: s.target,
      recommendation_id: card.recommendation_id,
    });
  expect(await source()).toMatchObject({ available: true, proof: expect.any(Object) });
  s.team.source_version = "2";
  expect(await source()).toEqual({ available: false, proof: null });
  expect(sources.activities.teamContext).toHaveBeenCalled();
});

it("跳过仅当前方向，已认识不再发现，重开授权不能复用旧卡", async () => {
  const { s, discover, service, team } = sample(db);
  const first = person(await discover());
  await service.react(s.actor, s.eventId, first.recommendation_id, "skip");
  expect((await discover()).items.every((x) => x.kind !== "person")).toBe(true);
  const other = person(await team());
  await service.react(s.actor, s.eventId, other.recommendation_id, "known");
  expect((await team()).items).toHaveLength(0);
  Object.assign(s.other, { consent_revision: "b".repeat(64) });
  expect(
    await service.source({
      user_id: s.actor,
      event_id: s.eventId,
      target_id: s.target,
      recommendation_id: first.recommendation_id,
    }),
  ).toEqual({ available: false, proof: null });
});

it("只可选本场仍有效的自己的需要，停止后原方向与原卡均失效", async () => {
  const { s, service } = sample(db);
  const direction = s.needs.get(s.actor)!.rank[0]!.id;
  const load = () => service.discover(s.actor, s.eventId, { direction });
  const shown = person(await load());
  s.needs.delete(s.actor);
  await expect(load()).rejects.toMatchObject({ code: "conflict" });
  expect(
    await service.source({
      user_id: s.actor,
      event_id: s.eventId,
      target_id: s.target,
      recommendation_id: shown.recommendation_id,
    }),
  ).toEqual({ available: false, proof: null });
});

it("结束后只有曾看过且仍允许查看的回顾，不重放意向或发起新介绍", async () => {
  const { s, discover, team, claim, service } = sample(db);
  const card = person(await discover());
  s.ended = true;
  s.event.current_phase = "after";
  s.needs.clear();
  const result = await discover();
  expect(result.ended).toBe(true);
  expect(person(result)).toMatchObject({ kind: "review", id: s.target });
  expect(JSON.stringify(result)).not.toMatch(/路线图|室内定位|误差记录/);
  expect(
    await service.source({
      user_id: s.actor,
      event_id: s.eventId,
      target_id: s.target,
      recommendation_id: card.recommendation_id,
    }),
  ).toEqual({ available: false, proof: null });
  await expect(team()).rejects.toMatchObject({ code: "conflict" });
  expect(claim).toHaveBeenCalledTimes(1);
  s.people = [s.me];
  expect((await discover()).items).toHaveLength(0);
});

it("预计算只存编号和版本，缓存没到期也必须以新授权为准，停用后不能重放", async () => {
  const { s, cache, service, discover, claim } = sample(db);
  const warm = await service.precompute(s.eventId, s.actor, new AbortController().signal);
  expect(warm?.candidates[0]?.userId).toBe(s.target);
  expect(JSON.stringify(warm)).not.toMatch(/林禾|乔木|室内定位|路线图/);
  cache.read.mockResolvedValue(warm);
  s.other.cite = [];
  expect((await discover()).items.every((x) => x.kind !== "person")).toBe(true);
  expect(claim).not.toHaveBeenCalled();
  s.published = false;
  await expect(discover()).rejects.toMatchObject({ code: "forbidden" });
  expect(cache.read).toHaveBeenCalledTimes(1);
});

it("曝光额度暂不可用时只补当前板块，复核中撤下的队伍不能再出现", async () => {
  const { s, discover, claim } = sample(db);
  claim.mockResolvedValueOnce({ ids: [], unavailable: true });
  const feed = await discover();
  expect(feed.paused).toBe(true);
  expect(feed.items.map((x) => x.kind)).toEqual(["team"]);
  claim.mockImplementationOnce(async () => {
    s.items = [];
    return { ids: [s.target], unavailable: false };
  });
  expect((await discover()).items.map((x) => x.kind)).toEqual(["person"]);
});

it("曾看过也不能在关闭再授权后凭旧编号回看", async () => {
  const { s, discover } = sample(db);
  Object.assign(s.other, { consent_revision: "a".repeat(64) });
  expect(person(await discover()).id).toBe(s.target);
  Object.assign(s.other, { consent_revision: "b".repeat(64) });
  s.ended = true;
  expect((await discover()).items).toEqual([]);
});

it("HTTP 读入口核对登录、当场发布与查询边界，反应还需本人来源", async () => {
  const { s, service } = sample(db);
  const origin = "https://demo.invalid";
  const { app } = createApp([
    createDiscoveryModule(service, async (r) => (r.headers.has("Cookie") ? s.actor : null), origin),
  ]);
  const path = "/api/match/events/" + s.eventId;
  const address = path + "/discover";
  const headers = { Cookie: "fictional", "Content-Type": "application/json" };
  expect((await app.request(address)).status).toBe(401);
  const read = await app.request(address, { headers });
  expect(read.headers.get("cache-control")).toContain("no-store");
  const card = person(DiscoveryFeed.parse(await read.json()));
  const react = path + "/recommendations/" + card.recommendation_id + "/reaction";
  const request = { method: "POST", headers, body: JSON.stringify({ reaction: "known" }) };
  expect(
    (
      await app.request(react, {
        ...request,
        headers: { ...headers, Origin: "https://other.invalid" },
      })
    ).status,
  ).toBe(403);
  expect(
    (await app.request(react, { ...request, headers: { ...headers, Origin: origin } })).status,
  ).toBe(200);
  for (const query of ["?direction=abc", "?about_me=1", "?direction=interest&direction=interest"])
    expect((await app.request(address + query, { headers })).status).toBe(400);
  const team = path + "/teams/" + s.team.activity_id + "/" + s.team.target_id + "/people";
  s.published = false;
  for (const route of [address, team])
    expect((await app.request(route, { headers })).status).toBe(403);
});
