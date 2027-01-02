import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { createApp } from "@jiaoji/server";
import { PersonDetail, type DiscoveryFeed } from "@jiaoji/schema";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { createMatchModule } from "../src/routes";
import { createMatchService, MatchError } from "../src/service";
import { sessionKey } from "../src/service/sessions";
import { checked, encode } from "../src/session-store/state";
import { guarded } from "./fixtures/authorized-dialogue";
import { fact } from "./fixtures/evidence-input";

let database: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  database = await createTestDb();
  db = database.db as unknown as Db;
}, 60_000);
afterAll(async () => {
  await database.pg.close();
});

function person(feed: DiscoveryFeed) {
  const row = feed.items.find((item) => item.kind === "person");
  if (row?.kind !== "person") throw new Error("没有虚构人物卡");
  return row.person;
}

function fixture() {
  const demo = guarded(db);
  const { s, match, app } = demo;
  const reader = { userId: s.actor, eventId: s.eventId };
  const base = "/api/match/people/" + s.target;
  const path = base + "?event_id=" + s.eventId;
  const byKey = (key: string) => app.request(path + "&recommendation_id=" + key);
  const detail = (recommendationId: string) =>
    match.getPerson({ ...reader, recommendationId }, s.target);
  return { ...demo, reader, base, path, byKey, detail };
}

it("传入两个来源时，不论推荐号有效、过期或属于另一张卡，都要求从原入口重新打开", async () => {
  const { browse, owner, match, s, discover, app, path, defaults } = fixture();
  const reply = (await browse()).people[0]!;
  const discovery = person(await discover());
  const query = path + "&conversation=" + owner.conversationId + "&recommendation_id=";
  const keys = [reply.recommendation_id!, discovery.recommendation_id, randomUUID()];
  for (const recommendationId of keys) {
    const res = await app.request(query + recommendationId);
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("重新打开");
    await expect(match.getPerson({ ...owner, recommendationId }, s.target)).rejects.toThrow(
      /重新打开/u,
    );
  }
  const guest = createApp([createMatchModule(match, async () => null)]);
  expect((await guest.app.request(query + keys[0])).status).toBe(401);
  expect(defaults).not.toHaveBeenCalled();
});

it("直接调用服务也拒绝双来源，推荐号缺场次或为空时不能走默认场次", async () => {
  const { s, match, owner, defaults, detail, browse } = fixture();
  const recommendationId = (await browse()).people[0]!.recommendation_id!;
  await expect(match.getPerson({ ...owner, recommendationId }, s.target)).rejects.toThrow(
    /重新打开/u,
  );
  await expect(match.getPerson({ userId: s.actor, recommendationId }, s.target)).rejects.toThrow(
    /活动/u,
  );
  await expect(detail("")).rejects.toBeInstanceOf(MatchError);
  expect(defaults).not.toHaveBeenCalled();
});

it("同一个人同场分别从发现和队伍进入，按指定记录返回理由，不能拿最近一张代替", async () => {
  const { s, discover, team, detail, byKey, app, path, defaults } = fixture();
  const other = fact("实现过断网续传和本地缓存恢复");
  s.other.rank.push(other);
  s.other.cite.push(other);
  s.team.gaps = ["离线缓存方案"];
  const first = person(await discover());
  const second = person(await team());
  expect(first.reason).toContain("室内定位");
  expect(second.reason).toContain("本地缓存");
  expect(first.recommendation_id).not.toBe(second.recommendation_id);
  for (const { id, recommendation_id, reason } of [second, first]) {
    const response = await byKey(recommendation_id.toUpperCase());
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    const body = PersonDetail.parse(await response.json());
    expect(body.brief).toMatchObject({ id, recommendation_id, reason });
    expect(body.coverage).toBeUndefined();
    expect((await detail(recommendation_id)).brief).toMatchObject({
      id,
      recommendation_id,
      reason,
    });
  }
  const direct = PersonDetail.parse(await (await app.request(path)).json());
  expect(direct.brief).not.toHaveProperty("recommendation_id");
  expect(direct.brief).not.toHaveProperty("reason");
  s.team.source_version = "2";
  expect((await byKey(second.recommendation_id)).status).toBe(404);
  expect((await byKey(first.recommendation_id)).status).toBe(200);
  expect(defaults).not.toHaveBeenCalled();
});

it("对话按本次简卡取对照，同人随后仅浏览时不能沿用上一轮证据，旧客户端仍可只传对话号", async () => {
  const { match, s, owner, sessions, find, browse, defaults, app, base } = fixture();
  const first = (await find()).people[0]!;
  const key = sessionKey(owner);
  const stored = checked(JSON.parse(encode(s.actor, await sessions.get(key)).data));
  await sessions.set(key, stored);
  const initial = await match.getPerson(owner, s.target);
  expect(initial.brief.recommendation_id).toBe(first.recommendation_id);
  expect(initial.coverage?.length).toBeGreaterThan(0);
  const next = (await browse()).people[0]!;
  expect(next.recommendation_id).not.toBe(first.recommendation_id);
  defaults.mockResolvedValue(s.eventId);
  const response = await app.request(base + "?conversation=" + owner.conversationId);
  expect(response.status).toBe(200);
  const body = PersonDetail.parse(await response.json());
  expect(body.brief.recommendation_id).toBe(next.recommendation_id);
  expect(body.coverage).toBeUndefined();
});

it("会话的人物号相同也不能借发现页的推荐号或已被覆盖的简卡", async () => {
  const { match, s, owner, sessions, browse, discover } = fixture();
  const previous = (await browse()).people[0]!;
  await browse();
  const elsewhere = person(await discover());
  for (const recommendation_id of [elsewhere.recommendation_id, previous.recommendation_id!]) {
    const key = sessionKey(owner);
    const state = await sessions.get(key);
    state.briefs[s.target]!.recommendation_id = recommendation_id;
    await sessions.set(key, state);
    await expect(match.getPerson(owner, s.target)).rejects.toBeInstanceOf(MatchError);
  }
});

it("活动结束只能复看仍允许的最近一张卡，不恢复旧理由或失效记录", async () => {
  const { s, discover, team, detail } = fixture();
  const old = person(await discover());
  const last = person(await team());
  s.ended = true;
  s.event.current_phase = "after";
  s.needs.clear();
  const review = person(await discover());
  expect(review.recommendation_id).toBe(last.recommendation_id);
  expect((await detail(last.recommendation_id)).brief).toMatchObject({
    reason: review.reason,
    recommendation_id: last.recommendation_id,
  });
  await expect(detail(old.recommendation_id)).rejects.toBeInstanceOf(MatchError);
  s.members[1]!.admission_id = randomUUID();
  await expect(detail(last.recommendation_id)).rejects.toBeInstanceOf(MatchError);
});

it("正确推荐号也必须属于本场、本人及该候选，读取途中收紧权限仍拒绝", async () => {
  const { match, s, reader, discover, byKey, data } = fixture();
  const recommendationId = person(await discover()).recommendation_id;
  const from = { ...reader, recommendationId };
  await expect(match.getPerson(from, randomUUID())).rejects.toBeInstanceOf(MatchError);
  await expect(match.getPerson({ ...from, userId: s.target }, s.target)).rejects.toBeInstanceOf(
    MatchError,
  );
  await expect(
    match.getPerson({ ...from, eventId: randomUUID() }, s.target),
  ).rejects.toBeInstanceOf(MatchError);
  const profile = data.profile;
  vi.spyOn(data, "profile").mockImplementationOnce(async (...args) => {
    const result = await profile(...args);
    s.people = [s.me];
    return result;
  });
  expect((await byKey(recommendationId)).status).toBe(404);
  s.people = [s.me, s.other];
  s.published = false;
  expect((await byKey(recommendationId)).status).toBe(404);
});

it("未接授权校验的基础服务不凭推荐号取数，跨场或张冠李戴的资料不返回", async () => {
  const { s, reader, data, sessions, chat, defaults } = fixture();
  defaults.mockResolvedValue(s.eventId);
  const raw = createMatchService({ data, sessions, chat, resolveEvent: defaults });
  await expect(
    raw.getPerson({ ...reader, recommendationId: randomUUID() }, s.target),
  ).rejects.toBeInstanceOf(MatchError);
  expect(defaults).not.toHaveBeenCalled();
  const base = (await data.card(s.eventId, s.actor, s.target))!;
  vi.spyOn(data, "card")
    .mockResolvedValueOnce({ ...base, userId: randomUUID() })
    .mockResolvedValueOnce({ ...base, eventId: randomUUID() });
  for (let index = 0; index < 2; index++)
    await expect(raw.getPerson(reader, s.target)).rejects.toBeInstanceOf(MatchError);
  expect((await raw.getPerson(reader, s.target)).brief.id).toBe(s.target);
});

it("老会话未保存逐条对照来源时，唯一记录仍能看，同人多张卡时不推断旧对照", async () => {
  const { match, s, owner, sessions, find, browse } = fixture();
  const first = (await find()).people[0]!;
  const key = sessionKey(owner);
  async function legacy() {
    const saved = await sessions.get(key);
    for (const run of saved.runs) {
      for (const entry of run.people) delete entry.recommendation_id;
    }
    saved.briefs[s.target]!.reason = "不能直接复用的旧理由";
    await sessions.set(key, checked(JSON.parse(encode(s.actor, saved).data)));
    return match.getPerson(owner, s.target);
  }
  const original = await legacy();
  expect(original.brief.reason).toBe(first.reason);
  expect(original.coverage?.length).toBeGreaterThan(0);
  const next = (await browse()).people[0]!;
  const latest = await legacy();
  expect(latest.brief.recommendation_id).toBe(next.recommendation_id);
  expect(latest.brief.reason).toBe(next.reason);
  expect(latest.coverage).toBeUndefined();
});

it("只传推荐号也按当时对话的本次需求复验，原需求丢失不能换用后来同人的另一张卡", async () => {
  const { sessions, policy, owner, find, browse, detail } = fixture();
  const loadIntent = async (userId: string, conversationId: string, key: string) =>
    (await sessions.get(sessionKey({ userId, conversationId }))).recommendationIntents?.[key];
  Object.assign(policy, { loadIntent });
  const first = (await find()).people[0]!;
  const next = (await browse()).people[0]!;
  for (const row of [first, next]) {
    const { recommendation_id, reason } = row;
    expect((await detail(recommendation_id!)).brief).toMatchObject({ recommendation_id, reason });
  }
  const key = sessionKey(owner);
  const state = await sessions.get(key);
  delete state.recommendationIntents;
  await sessions.set(key, state);
  await expect(detail(first.recommendation_id!)).rejects.toBeInstanceOf(MatchError);
  expect((await detail(next.recommendation_id!)).brief.recommendation_id).toBe(
    next.recommendation_id,
  );
});
it("基础读服务不能用别的活动、旧会话或另一人的身份覆盖当前详情", async () => {
  const { s, reader, data, sessions, chat, defaults, owner, browse } = fixture();
  defaults.mockResolvedValue(s.eventId);
  const raw = createMatchService({ data, sessions, chat, resolveEvent: defaults });
  await expect(
    raw.getPerson({ ...reader, eventId: randomUUID() }, s.target),
  ).rejects.toBeInstanceOf(MatchError);
  await browse();
  const key = sessionKey(owner);
  const state = await sessions.get(key);
  await sessions.set(key, { ...state, eventId: randomUUID() });
  await expect(raw.getPerson(owner, s.target)).rejects.toBeInstanceOf(MatchError);
  state.briefs[s.target]!.id = randomUUID();
  await sessions.set(key, state);
  await expect(raw.getPerson(owner, s.target)).rejects.toBeInstanceOf(MatchError);
});

it("底层返回同人另一条有效推荐时不接受，取资料途中队伍需求变更也不放行", async () => {
  const { s, journal, discover, team, byKey, data } = fixture();
  const first = person(await discover());
  const second = person(await team());
  const other = await journal.read(s.actor, s.eventId, second.recommendation_id);
  vi.spyOn(journal, "read").mockResolvedValueOnce(other);
  expect((await byKey(first.recommendation_id)).status).toBe(404);
  const profile = data.profile;
  vi.spyOn(data, "profile").mockImplementationOnce(async (...args) => {
    const result = await profile(...args);
    s.team.source_version = "2";
    return result;
  });
  expect((await byKey(second.recommendation_id)).status).toBe(404);
  expect((await byKey(first.recommendation_id)).status).toBe(200);
});

it("对比表同样只选当前卡片的逐条对照，后续浏览不借用上轮的匹配", async () => {
  const { s, data, sessions, chat, defaults, owner, find, browse } = fixture();
  await find();
  await browse();
  defaults.mockResolvedValue(s.eventId);
  const raw = createMatchService({ data, sessions, chat, resolveEvent: defaults });
  const another = randomUUID();
  vi.spyOn(data, "profile").mockImplementation(async (_event, _viewer, id) => ({
    id,
    name: "虚构参加者",
  }));
  const result = await raw.compareTable(owner, [s.target, another]);
  expect(result.people).toHaveLength(2);
  expect(result.rows).toEqual([]);
});
