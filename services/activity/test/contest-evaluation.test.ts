import { eq } from "drizzle-orm";
import { activities } from "../src/db";
import { contest, type ContestState } from "../src/contest";
import { createActivityTools } from "../src/tools";
import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { afterAll, beforeAll, expect, it } from "vitest";
import { contestRoom } from "./fixtures/contest-room";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(async () => memory?.pg.close());

it("先投评再加入项目，队友重交时撤掉原先的自投和自评，票可另投", async () => {
  const room = await contestRoom(db, true);
  const { judge, one, two, score, vote, view, action, group, groups, makers, submit } = room;
  await score(judge, one);
  await vote(judge, one);
  await action(judge, group!, "apply", { team_id: groups[0], note: "协作绘制" });
  await action(makers[0]!, group!, "accept", { team_id: groups[0], user_id: judge });
  expect(await submit(makers[0]!, "街巷协作")).toBe(one);
  const mine = await view(judge);
  expect(mine.my_scores).toEqual({});
  expect(mine.my_votes).toEqual([]);
  expect((await view()).results?.find((row) => row.entry_id === one)).toMatchObject({
    score: null,
    votes: 0,
    judged_by: 0,
    rank: null,
  });
  await expect(score(judge, one)).rejects.toMatchObject({ code: "forbidden" });
  await expect(vote(judge, one)).rejects.toMatchObject({ code: "forbidden" });
  await expect(vote(judge, two)).resolves.toMatchObject({ data: { my_votes: [two] } });
});

it("评分逐项校验，修改只替换本人这一份，成员与其他评委看不到汇总", async () => {
  const {
    one,
    config,
    judge,
    reviewer,
    visitor,
    design,
    demo,
    score,
    rate,
    view,
    configure,
    publish,
  } = await contestRoom(db);
  for (const input of [
    { [design]: 2 },
    { [design]: 7, [demo]: 1 },
    { [design]: 1.2, [demo]: 0 },
    { [design]: 2, [demo]: 1, [randomUUID()]: 1 },
  ]) {
    await expect(rate(judge, one, input)).rejects.toMatchObject({ code: "validation_failed" });
  }
  await expect(score(visitor, one)).rejects.toMatchObject({ code: "forbidden" });
  await score(judge, one, 1, 2);
  await score(judge, one, 6, 4);
  expect((await view(reviewer)).my_scores).toEqual({});
  await score(reviewer, one, 0, 0);
  expect((await view()).results?.find((item) => item.entry_id === one)).toMatchObject({
    score: 5,
    judged_by: 2,
  });
  expect((await view(judge)).results).toBeNull();
  expect((await view(visitor)).results).toBeNull();
  await expect(configure({ criteria: config.criteria.slice(0, 1) })).rejects.toMatchObject({
    code: "conflict",
  });
  await expect(publish(judge)).rejects.toMatchObject({ code: "forbidden" });
});

it("重投同一项只占一票，取消或项目撤回后可改投，不能投本人或越过票数", async () => {
  const { visitor, makers, host, one, two, three, vote, action, board, view, metrics } =
    await contestRoom(db);
  const request = randomUUID();
  await expect(vote(makers[0]!, one)).rejects.toMatchObject({ code: "forbidden" });
  await vote(visitor, one, true, request);
  await vote(visitor, one, true, request);
  await vote(visitor, one);
  expect((await view(visitor)).my_votes).toEqual([one]);
  await expect(vote(visitor, two)).rejects.toMatchObject({ code: "conflict" });
  await vote(visitor, one, false);
  expect(await metrics()).toContainEqual({ label: "投票人数", value: "0" });
  await vote(visitor, two);
  await action(host, board, "remove", { entry_id: two });
  expect((await view(visitor)).my_votes).toEqual([]);
  expect(await metrics()).toContainEqual({ label: "投票人数", value: "0" });
  await vote(visitor, three);
  expect((await view(visitor)).my_votes).toEqual([three]);
  await expect(vote(visitor, two)).rejects.toMatchObject({ code: "not_found" });
});

it("移出剔除投票和评分，同毫秒重入不复活，重新任命只能重新打分", async () => {
  const { one, two, judge, reviewer, admissions, score, vote, view, configure, publish } =
    await contestRoom(db);
  await score(judge, one);
  await vote(judge, one);
  await score(reviewer, one, 5, 1);
  admissions.delete(judge);
  expect((await view()).results?.find((row) => row.entry_id === one)).toMatchObject({
    score: 6,
    votes: 0,
    judged_by: 1,
  });
  await expect(view(judge)).rejects.toMatchObject({ code: "not_found" });
  admissions.set(judge, randomUUID());
  const fresh = await view(judge);
  expect(fresh.is_judge).toBe(false);
  expect(fresh.my_votes).toEqual([]);
  expect(fresh.my_scores).toEqual({});
  await expect(score(judge, one)).rejects.toMatchObject({ code: "forbidden" });
  await vote(judge, two);
  await configure({ judges: [judge, reviewer] });
  expect((await view(judge)).my_scores).toEqual({});
  const published = await publish();
  expect(published.results?.find((row) => row.entry_id === one)).toMatchObject({
    score: 6,
    votes: 0,
    judged_by: 1,
  });
  expect(published.results?.find((row) => row.entry_id === two)).toMatchObject({ votes: 1 });
});

it("按赛道并列，未评不排名，公布后项目、评委和观众离场不改名次与导出统计", async () => {
  const {
    one,
    two,
    three,
    four,
    judge,
    visitor,
    makers,
    reviewer,
    admissions,
    score,
    vote,
    assign,
    view,
    publish,
    metrics,
  } = await contestRoom(db);
  await expect(assign(one, "未知")).rejects.toMatchObject({ code: "not_found" });
  for (const entry of [one, two, three]) await assign(entry, "设计");
  await assign(four, "应用");
  await score(judge, one);
  await score(judge, two);
  await score(judge, four, 1, 0);
  await vote(visitor, two);
  const { results } = await publish();
  const row = (id: string) => results?.find((result) => result.entry_id === id);
  expect(row(one)).toMatchObject({ rank: 1, track: "设计", score: 8 });
  expect(row(two)).toMatchObject({ rank: 1, track: "设计", score: 8, votes: 1 });
  expect(row(three)).toMatchObject({ rank: null, track: "设计", score: null });
  expect(row(four)).toMatchObject({ rank: 1, track: "应用", score: 1 });
  const before = await metrics();
  for (const id of [visitor, judge, makers[0]!]) admissions.delete(id);
  expect((await view(reviewer)).results).toEqual(results);
  expect((await publish()).results).toEqual(results);
  expect(await metrics()).toEqual(before);
  await expect(score(reviewer, three)).rejects.toMatchObject({ code: "conflict" });
  await expect(assign(four, "设计")).rejects.toMatchObject({ code: "conflict" });
});

it("开始时刻开放，比赛截止时刻拒绝提交、改分和撤票，活动结束后在有效期内评委仍能打分", async () => {
  const { now, gate, one, judge, visitor, score, vote, configure, view } = await contestRoom(db);
  const start = now.getTime() + 1000;
  const opens_at = new Date(start).toISOString();
  const closes_at = new Date(start + 1000).toISOString();
  await expect(configure({ opens_at, closes_at: opens_at })).rejects.toMatchObject({
    code: "validation_failed",
  });
  await configure({ opens_at, closes_at });
  await expect(score(judge, one)).rejects.toMatchObject({ code: "conflict" });
  await expect(vote(visitor, one)).rejects.toMatchObject({ code: "conflict" });
  now.setTime(start);
  await vote(visitor, one);
  gate.ends_at = opens_at;
  now.setTime(start + 999);
  await score(judge, one);
  await expect(vote(visitor, one, false)).rejects.toMatchObject({ code: "conflict" });
  gate.ends_at = null;
  now.setTime(start + 1000);
  await expect(score(judge, one, 0, 0)).rejects.toMatchObject({ code: "conflict" });
  await expect(vote(visitor, one, false)).rejects.toMatchObject({ code: "conflict" });
  expect((await view(visitor)).my_votes).toEqual([one]);
});

it("管理员兼评委也须比赛开放，零票不可投，缺少本次入场凭据时不记投票", async () => {
  const { one, host, visitor, judge, score, vote, update, configure, admissions, view } =
    await contestRoom(db);
  await configure({ judges: [host, judge], audience_votes: 0 });
  await expect(vote(visitor, one)).rejects.toMatchObject({ code: "conflict" });
  await update({ open: false });
  await expect(score(host, one)).rejects.toMatchObject({ code: "conflict" });
  await update({ open: true });
  await configure({ audience_votes: 1 });
  admissions.set(visitor, "");
  await expect(vote(visitor, one)).rejects.toMatchObject({ code: "forbidden" });
  expect((await view(visitor)).my_votes).toEqual([]);
});
it("只有管理者明确撤榜后才按当前有效票重新统计", async () => {
  const { one, id, host, visitor, judge, score, vote, publish, view, action, admissions } =
    await contestRoom(db);
  await score(judge, one);
  await vote(visitor, one);
  const before = await publish();
  admissions.set(visitor, randomUUID());
  expect((await view()).results).toEqual(before.results);
  await expect(action(judge, id, "unpublish")).rejects.toMatchObject({ code: "forbidden" });
  await action(host, id, "unpublish");
  expect((await view(visitor)).results).toBeNull();
  const after = await publish();
  expect(after.results?.find((row) => row.entry_id === one)).toMatchObject({ votes: 0, score: 8 });
});

it("两次并发改投同时争最后一票，只保留一次，客户端不能指定入场凭据或代投", async () => {
  const { one, two, id, visitor, reviewer, admissions, vote, action, view } = await contestRoom(db);
  const attempts = await Promise.allSettled([vote(visitor, one), vote(visitor, two)]);
  expect(attempts.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  expect(attempts.filter((result) => result.status === "rejected")).toHaveLength(1);
  const mine = await view(visitor);
  expect(mine.my_votes).toHaveLength(1);
  expect(JSON.stringify(mine)).not.toContain(admissions.get(visitor)!);
  const entry_id = mine.my_votes[0]!;
  await action(visitor, id, "vote", {
    entry_id,
    on: false,
    user_id: reviewer,
    admission_id: admissions.get(reviewer),
  });
  expect((await view(visitor)).my_votes).toEqual([]);
  expect((await view(reviewer)).my_votes).toEqual([]);
});
it("助手查询比赛只读实际开关和时间边界，管理者也拿不到未公布的排名", async () => {
  const { eventId, service, host, now, configure, update } = await contestRoom(db);
  const tools = createActivityTools(
    {
      hosts: async () => {
        throw Error("不应读取主办方资料");
      },
    },
    { matchEvent: async () => ({ event_id: eventId }) },
    service,
    () => new Date(now),
  );
  const tool = tools.find((item) => item.definition.name === "activity_contest")!;
  const ask = () =>
    tool.run(
      { userId: host, conversationId: randomUUID(), turn: 1 },
      {},
      { emitUi: async () => randomUUID() },
    );
  const start = now.getTime() + 10;
  const opens_at = new Date(start).toISOString(),
    closes_at = new Date(start + 20).toISOString();
  await configure({ opens_at, closes_at });
  expect(await ask()).toMatchObject({ contests: [{ open: false, results: null }] });
  now.setTime(start);
  expect(await ask()).toMatchObject({ contests: [{ open: true, results: null }] });
  now.setTime(start + 20);
  expect(await ask()).toMatchObject({ contests: [{ open: false, results: null }] });
  await configure({ opens_at: null, closes_at: null });
  await update({ links: {} });
  expect(await ask()).toMatchObject({ contests: [{ open: false, results: null }] });
});
it("旧票缺少本轮入场标记时不恢复，注销同时清掉服务端持有的投票标记", async () => {
  const { visitor, one, host, id, view, vote, admissions } = await contestRoom(db);
  await vote(visitor, one);
  const [row] = await db.select().from(activities).where(eq(activities.id, id));
  const state = row!.state as ContestState;
  expect(state.voterAdmissions?.[visitor]).toBe(admissions.get(visitor));
  const forgotten = JSON.stringify(contest.forget(state, visitor));
  expect(forgotten).not.toContain(visitor);
  expect(forgotten).not.toContain(admissions.get(visitor)!);
  await db
    .update(activities)
    .set({ state: { ...state, voterAdmissions: undefined } })
    .where(eq(activities.id, id));
  expect((await view(visitor)).my_votes).toEqual([]);
  expect((await view(host)).results?.find((row) => row.entry_id === one)).toMatchObject({
    votes: 0,
  });
});

it("保存设置不能把票限降到已投票数以下，已离场者的旧票不影响设置", async () => {
  const { one, two, visitor, configure, admissions, vote, view } = await contestRoom(db);
  await configure({ audience_votes: 3 });
  await vote(visitor, one);
  await vote(visitor, two);
  await expect(configure({ audience_votes: 1 })).rejects.toMatchObject({ code: "conflict" });
  expect((await view(visitor)).my_votes).toEqual([one, two]);
  admissions.set(visitor, randomUUID());
  await configure({ audience_votes: 1 });
  expect((await view(visitor)).my_votes).toEqual([]);
});

it("历史记录缺评分项不当作零分计入，评委可重新补齐", async () => {
  const { id, one, design, judge, score, view } = await contestRoom(db);
  await score(judge, one);
  const [row] = await db.select().from(activities).where(eq(activities.id, id));
  const state = row!.state as ContestState;
  const scores = { [judge]: { [one]: { [design]: 3 } } };
  await db
    .update(activities)
    .set({ state: { ...state, scores } })
    .where(eq(activities.id, id));
  expect((await view(judge)).my_scores).toEqual({});
  const result = (await view()).results?.find((entry) => entry.entry_id === one);
  expect(result).toMatchObject({ judged_by: 0, rank: null, score: null });
  await score(judge, one);
  expect((await view()).results?.find((entry) => entry.entry_id === one)?.score).toBe(8);
});

it("未开放的手录名单和评委原值只给管理本人，助手和参加者均拿不到", async () => {
  const { service, host, judge, eventId, config } = await contestRoom(db);
  const entrants = [{ id: randomUUID(), title: "虚构乙队", by: "星河社" }];
  const created = await service.create(host, eventId, {
    kind: "contest",
    open: false,
    config: { ...config, source: "manual", entrants },
  });
  expect(created.config).toMatchObject({ entrants, judges: config.judges });
  for (const result of [
    await service.list(judge, eventId),
    await service.list(host, eventId, "assistant"),
  ]) {
    const item = result.items.find((value) => value.id === created.id);
    if (item) {
      expect(item.config).not.toHaveProperty("entrants");
      expect(item.config).toMatchObject({ judges: [] });
      expect(JSON.stringify(item)).not.toContain(entrants[0]!.title);
    }
  }
  await expect(
    service.create(host, eventId, { kind: "contest", config: { ...config, entrants } }),
  ).rejects.toMatchObject({ code: "validation_failed" });
});
