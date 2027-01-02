import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { type DiscoveryFeed, DiscoveryQuery, TeamSearch } from "@jiaoji/schema";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { sample } from "./fixtures/discovery";

let database: Awaited<ReturnType<typeof createTestDb>>;
beforeAll(async () => {
  database = await createTestDb();
}, 60_000);
afterAll(async () => {
  await database.pg.close();
});

function setup() {
  const scene = sample(database.db as unknown as Db);
  const { actor, eventId, target, s, service } = scene;
  const pool = vi.fn(
    async (_params: { event_id: string; scope: string }): Promise<{ ids: string[] | null }> => ({
      ids: [target],
    }),
  );
  scene.policy.sources.activities.pool = pool;
  return {
    ...scene,
    pool,
    find: (query: DiscoveryQuery) => service.discover(actor, eventId, query),
    teamFind: (query: TeamSearch) =>
      service.team(actor, eventId, s.team.activity_id, s.team.target_id, query),
  };
}

function people(feed: DiscoveryFeed) {
  return feed.items.flatMap((item) => (item.kind === "person" ? [item.person.id] : []));
}

it("只接受明确启用的筛选，普通发现不读签到和组队名单", async () => {
  for (const flag of [true, "all", "0", 1, "", null, ["1", "1"]]) {
    expect(DiscoveryQuery.safeParse({ checked_in: flag }).success).toBe(false);
    expect(TeamSearch.safeParse({ unteamed: flag }).success).toBe(false);
  }
  expect(DiscoveryQuery.parse({ direction: "interest", checked_in: "1" })).toHaveProperty(
    "direction",
    "interest",
  );
  expect(TeamSearch.parse({ gap: "1", unteamed: "1" })).toHaveProperty("gap", 1);
  const { find, pool, target } = setup();
  expect(people(await find({}))).toEqual([target]);
  expect(pool).not.toHaveBeenCalled();
});

it("对本场取交集，不把观众本人、未在场的编号或没有授权的人塞进缓存和曝光", async () => {
  const { find, actor, eventId, target, claim, pool, s } = setup();
  const excluded = randomUUID();
  const next = randomUUID();
  s.people.push({ ...s.other, user_id: excluded });
  s.members.push({ id: excluded, admission_id: randomUUID(), role: "member" });
  s.needs.set(excluded, s.needs.get(target)!);
  pool.mockImplementation(async ({ scope }) => ({
    ids: scope === "checked_in" ? [actor, target, excluded, next] : [target, actor, next],
  }));
  const feed = await find({ checked_in: "1", unteamed: "1" });
  expect(people(feed)).toEqual([target]);
  expect(JSON.stringify(feed)).not.toContain(excluded);
  expect(claim.mock.calls[0]?.[0].candidates.map((c) => c.userId)).toEqual([target]);
  expect(pool).toHaveBeenCalledWith({ event_id: eventId, scope: "checked_in" });
  expect(pool).toHaveBeenCalledWith({ event_id: eventId, scope: "no_team" });
});

it("按队伍缺口找人时也可缩小范围，名单为空不扩大到全场", async () => {
  const { teamFind, claim, pool, target } = setup();
  pool.mockResolvedValueOnce({ ids: [] });
  expect(people(await teamFind({ gap: 0, unteamed: "1" }))).toEqual([]);
  expect(claim).not.toHaveBeenCalled();
  expect(people(await teamFind({ gap: 0, checked_in: "1" }))).toEqual([target]);
});

it("候选已入队时交付前剔除，板块停用给出下一步", async () => {
  const { find, pool, target, claim } = setup();
  pool.mockResolvedValueOnce({ ids: [target] }).mockResolvedValueOnce({ ids: [] });
  expect(people(await find({ unteamed: "1" }))).toEqual([]);
  expect(claim).toHaveBeenCalledOnce();
  pool.mockResolvedValue({ ids: null });
  await expect(find({ checked_in: "1" })).rejects.toMatchObject({
    code: "bad_request",
    message: expect.stringContaining("取消"),
  });
  expect(claim).toHaveBeenCalledOnce();
});

it("无发布资格或已结束，不读取范围信息", async () => {
  const { find, pool, s } = setup();
  s.published = false;
  await expect(find({ checked_in: "1" })).rejects.toMatchObject({ code: "forbidden" });
  s.published = true;
  s.ended = true;
  await expect(find({ unteamed: "1" })).rejects.toMatchObject({ code: "conflict" });
  expect(pool).not.toHaveBeenCalled();
});
