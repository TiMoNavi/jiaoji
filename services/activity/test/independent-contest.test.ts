import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import type { ActivityView, ContestConfig } from "@jiaoji/schema";
import { afterAll, beforeAll, expect, it } from "vitest";
import { contest } from "../src/contest";
import { createActivityCards } from "../src/cards";
import { copySettings } from "../src/copy/configuration";
import { activity } from "./fixtures/contest-room";
let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(async () => memory?.pg.close());

function asContest(view?: ActivityView) {
  if (view?.kind !== "contest") throw Error("未找到比赛");
  return view;
}
function room() {
  const site = activity(db, true);
  const { host, eventId, service, action } = site;
  const create = async (
    config: Partial<ContestConfig>,
    links: Record<string, string> = {},
    open = true,
  ) => {
    const match = asContest(
      await service.create(host, eventId, {
        kind: "contest",
        open,
        links,
        config: { ...contest.defaultConfig(), ...config },
      }),
    );
    const id = match.id;
    const get = async (user = host, purpose?: "assistant") =>
      asContest((await service.list(user, eventId, purpose)).items.find((row) => row.id === id));
    const patch = async (config: Partial<ContestConfig>) => {
      const current = await get();
      return asContest(
        await service.update(host, eventId, id, {
          version: current.version,
          config: { ...current.config, ...config },
        }),
      );
    };
    const act = async (name: string, input: unknown = {}, user = host) =>
      asContest(await action(user, id, name, input));
    return { id, get, act, patch };
  };
  async function team(source: string, user: string, name: string) {
    const view = await action(user, source, "create", { name, recruiting: "" });
    if (view.kind !== "team") throw Error("未找到队伍");
    return view.data.my_team_id!;
  }
  return { ...site, create, team };
}
const conflict = { code: "conflict" };
const denied = { code: "forbidden" };
const invalid = { code: "validation_failed" };

it("创建者和兼任管理员读普通主页时按实际身份复核，不附管理字段或隐藏名单", async () => {
  const { host, visitor, judge, eventId, create, signups, gate, now, admissions } = room();
  const { id } = await create({ source: "members", scoring: "combined", judges: [judge] });
  const standing = signups.standing;
  signups.standing = async (input) =>
    input.user_id === visitor
      ? { standing: { role: "organizer", participant: true, onsite: true } }
      : standing(input);
  const reader = createActivityCards(
    db,
    signups,
    { gates: async () => ({ events: [gate] }) },
    () => now,
  );
  for (const user_id of [host, visitor]) {
    const input = { event_id: eventId, user_id };
    gate.people_visibility = "members";
    const home = await reader.home(input);
    const match = home.modules.find((row) => row.activity_id === id);
    expect(match?.actions).toContain("vote");
    expect(JSON.stringify(match)).not.toMatch(/judges|results|参赛人|admission_id|my_scores/);
    gate.people_visibility = "organizer";
    const limited = await reader.home(input);
    expect(limited.modules.find((row) => row.activity_id === id)?.actions).toEqual(["view"]);
    const published = [{ user_id, admission_id: admissions.get(user_id)! }];
    expect((await reader.cards({ ...input, published })).items).toEqual([]);
  }
});

it.each(["退场", "重入", "他人退场", "他人重入", "撤销管理权限", "收回名单"])(
  "查昵称期间%s不能把旧身份获准的参赛信息带出去",
  async (change) => {
    const { create, host, visitor, hooks, signups, admissions, gate } = room();
    const { get } = await create({ source: "members", scoring: "audience" });
    const user = change === "撤销管理权限" ? host : visitor;
    hooks.duringNames = () => {
      if (change === "退场") admissions.delete(user);
      if (change === "重入") admissions.set(user, randomUUID());
      const other = [...admissions.keys()].find((id) => id !== user && id !== host)!;
      if (change === "他人退场") admissions.delete(other);
      if (change === "他人重入") admissions.set(other, randomUUID());
      if (change === "撤销管理权限")
        signups.standing = async () => ({
          standing: { role: "member", participant: true, onsite: false },
        });
      if (change === "收回名单") gate.people_visibility = "organizer";
    };
    if (change === "收回名单") {
      expect((await get(user)).data.entries).toEqual([]);
    } else {
      await expect(get(user)).rejects.toMatchObject({ code: "not_found" });
    }
  },
);

it("篮球赛只接指定的队伍，不开作品也能录比分、名次和导出；公布前仅管理者可见", async () => {
  const { service, host, eventId, makers, team, create, visitor } = room();
  const group = await service.create(host, eventId, { kind: "team" });
  const extra = await service.create(host, eventId, { kind: "team" });
  await team(extra.id, visitor, "不属于本场比赛");
  const a = await team(group.id, makers[0]!, "云杉");
  const b = await team(group.id, makers[1]!, "芦苇");
  const { act, get } = await create({ source: "teams", scoring: "manual" }, { teams: group.id });
  expect((await get(visitor)).data.entries).toHaveLength(2);
  const result = { entry_id: a, scoreline: "62 比 57", rank: 1 };
  await expect(act("record", result, visitor)).rejects.toMatchObject(denied);
  await expect(act("vote", { entry_id: a, on: true }, visitor)).rejects.toMatchObject(conflict);
  await expect(act("publish")).rejects.toMatchObject(conflict);
  await act("record", result);
  await act("record", { entry_id: b, rank: 2 });
  for (const view of [await get(visitor), await get(host, "assistant")]) {
    expect(view.data.results).toBeNull();
    expect(view.data).not.toHaveProperty("manual");
    expect(JSON.stringify(view)).not.toContain("62 比 57");
  }
  expect((await get()).data.manual).toContainEqual(result);
  const { data } = await act("publish");
  expect(data.results).toMatchObject([
    { title: "云杉", ...result },
    { title: "芦苇", rank: 2 },
  ]);
  await expect(act("record", { entry_id: b, rank: 1 })).rejects.toMatchObject(conflict);
  expect((await get(visitor)).data.results).toEqual(data.results);
  expect((await get(host, "assistant")).data).toMatchObject({
    entries: [],
    entry_count: 2,
    results: data.results,
  });
  const report = await service.report(host, eventId);
  expect(report.tables[0]?.rows[0]).toContain(result.scoreline);
  expect((await service.list(host, eventId)).items.map((row) => row.kind)).not.toContain("board");
});

it("个人摄影赛只接作品；观众投票按赛道排名，同票并列，不能越权评分或自投", async () => {
  const { host, service, eventId, create, makers, action, visitor, judge } = room();
  const board = await service.create(host, eventId, { kind: "board" });
  const inputs = ["黄昏", "日出", "潮汐"];
  for (const [index, title] of inputs.entries())
    await action(makers[index]!, board.id, "submit", { title, summary: "", url: "" });
  const { act, get } = await create(
    { source: "entries", scoring: "audience", judges: [judge] },
    { entries: board.id },
  );
  const photo = (await get()).data.entries;
  const a = photo.find((row) => row.title === "黄昏")!.id;
  const b = photo.find((row) => row.title === "日出")!.id;
  expect((await get(judge)).data.is_judge).toBe(false);
  await expect(act("score", { entry_id: a, scores: {} }, judge)).rejects.toMatchObject(denied);
  await expect(act("vote", { entry_id: a, on: true }, makers[0])).rejects.toMatchObject(denied);
  await act("vote", { entry_id: a, on: true }, visitor);
  await act("vote", { entry_id: b, on: true }, visitor);
  const { data } = await act("publish");
  expect(data.results).toMatchObject([
    { rank: 1, votes: 1 },
    { rank: 1, votes: 1 },
    { rank: 3, votes: 0 },
  ]);
  expect((await service.list(host, eventId)).items.map((row) => row.kind)).toEqual([
    "board",
    "contest",
  ]);
});

it("只开比赛时可让本次入场者参赛，重入不关联原成绩，旧编号、账号、入场号不能代替参赛编号", async () => {
  const { judge, visitor, create, admissions, host } = room();
  const { act, get } = await create({ source: "members", scoring: "jury", judges: [judge] });
  const current = await get(judge);
  const mine = current.data.entries.find((row) => row.mine)!;
  expect(current.data.entries).toHaveLength(admissions.size - 1);
  expect(mine.title).toContain("参赛人");
  for (const id of [host, judge, visitor, admissions.get(visitor)!])
    expect(JSON.stringify(current)).not.toContain(id);
  const scores = { [current.config.criteria[0]!.id]: 9 };
  const score = (entry_id: string) => act("score", { entry_id, scores }, judge);
  await expect(score(mine.id)).rejects.toMatchObject(denied);
  const old = (await get(visitor)).data.entries.find((row) => row.mine)!.id;
  await score(old);
  const oldSeat = admissions.get(visitor)!;
  admissions.set(visitor, randomUUID());
  const next = (await get(visitor)).data.entries.find((row) => row.mine)!;
  expect(next.id).not.toBe(old);
  expect((await get(judge)).data.my_scores).toEqual({});
  for (const id of [old, oldSeat, visitor])
    await expect(score(id)).rejects.toMatchObject({ code: "not_found" });
  await score(next.id);
  const published = await act("publish");
  expect(published.data.results?.[0]).toMatchObject({ entry_id: next.id, rank: 1, score: 9 });
  admissions.set(visitor, randomUUID());
  expect((await get(visitor)).data.results?.[0]).toMatchObject({
    title: "已离场的参赛者",
    rank: 1,
    score: 9,
  });
});

it("手录名单仅在开放后展示，评委、手录得分、助手和复制均按权限裁剪", async () => {
  const { create, visitor, host, service, eventId } = room();
  const a = { id: randomUUID(), title: "枫樱小组", by: "南山社" };
  const b = { id: randomUUID(), title: "望江小组" };
  const config = { source: "manual", scoring: "manual", entrants: [a, b] } as const;
  const { get, id, act, patch } = await create({ ...config, entrants: [a, b] }, {}, false);
  expect(JSON.stringify(await get(visitor))).not.toContain(a.title);
  await expect(act("record", { entry_id: a.id, rank: 1 })).rejects.toMatchObject(conflict);
  await service.update(host, eventId, id, { open: true, version: 0 });
  const member = await get(visitor);
  expect(member.data.entries[0]).toMatchObject(a);
  expect(member.config).not.toHaveProperty("entrants");
  expect(JSON.stringify(await get(host, "assistant"))).not.toContain(a.title);
  const copy = copySettings("contest", (await get()).config);
  expect(copy).toMatchObject({ source: "manual", scoring: "manual", judges: [] });
  expect(copy).not.toHaveProperty("entrants");
  for (const bad of [
    {},
    { rank: 0 },
    { score: -1 },
    { rank: 1.1 },
    { scoreline: "请加微信" },
    { score: 2, clear: true },
  ]) {
    await expect(act("record", { entry_id: a.id, ...bad })).rejects.toMatchObject(invalid);
  }
  await act("record", { entry_id: a.id, score: 0 });
  await act("record", { entry_id: b.id, score: 12.5 });
  await expect(patch({ entrants: [{ ...a, title: "更换参赛对象" }, b] })).rejects.toMatchObject(
    conflict,
  );
  await expect(patch({ source: "members", entrants: [] })).rejects.toMatchObject(conflict);
  await expect(patch({ scoring: "jury" })).rejects.toMatchObject(conflict);
  await act("record", { entry_id: a.id, clear: true });
  await act("record", { entry_id: a.id, score: 12.5 });
  expect((await act("publish")).data.results?.map((row) => row.rank)).toEqual([1, 1]);
  const assistant = await get(host, "assistant");
  expect(assistant.data).toMatchObject({ entry_count: 2, entries: [], results: null });
  expect(JSON.stringify(assistant)).not.toContain(a.title);
});

it("来源、赛道、名单与计分边界逐项校验，缺少上游只可先配置", async () => {
  const { host, service, eventId, create } = room();
  const group = await service.create(host, eventId, { kind: "team" });
  const board = await service.create(host, eventId, { kind: "board" });
  await expect(create({ source: "entries" }, { teams: group.id })).rejects.toMatchObject(invalid);
  await expect(
    create({ source: "teams" }, { teams: group.id, entries: board.id }),
  ).rejects.toMatchObject(invalid);
  await expect(create({ source: "manual" }, { entries: board.id })).rejects.toMatchObject(invalid);
  await expect(create({ scoring: "audience", audience_votes: 0 })).rejects.toMatchObject(invalid);
  const bad = { id: randomUUID(), title: "示例" };
  for (const entrants of [
    [bad, bad],
    [{ ...bad, track: "不存在" }],
    [{ ...bad, by: "fake@example.invalid" }],
  ]) {
    await expect(create({ source: "manual", entrants })).rejects.toMatchObject(invalid);
  }
  const { act } = await create({ source: "teams", scoring: "manual" });
  await expect(act("record", { entry_id: bad.id, rank: 1 })).rejects.toMatchObject(conflict);
});

it("删除队伍来源只转换直接关联的比赛，已公布结果和已计分对象仍在，撤榜后原队员仍须回避", async () => {
  const { host, service, eventId, makers, judge, visitor, create, team } = room();
  const primary = await service.create(host, eventId, { kind: "team" });
  const other = await service.create(host, eventId, { kind: "team" });
  const mine = await team(primary.id, makers[0]!, "蓝桥");
  await team(primary.id, makers[1]!, "尚未计分");
  const config = { source: "teams" as const, scoring: "audience" as const };
  const scored = await create(config, { teams: primary.id });
  const blank = await create(config, { teams: primary.id });
  const untouched = await create(config, { teams: other.id });
  const vote = { entry_id: mine, on: true };
  await scored.act("vote", vote, judge);
  const published = await scored.act("publish");
  await service.remove(host, eventId, primary.id);
  const after = await scored.get();
  expect(after.links).toEqual({});
  expect(after.config).toMatchObject({ source: "manual", entrants: [{ id: mine, title: "蓝桥" }] });
  expect((await scored.get(visitor)).data.results).toEqual(published.data.results);
  expect((await blank.get()).config).toMatchObject({ source: "manual", entrants: [] });
  expect((await untouched.get()).links).toEqual({ teams: other.id });
  await expect(
    service.update(host, eventId, scored.id, { version: 0, open: false }),
  ).rejects.toMatchObject(conflict);
  await scored.act("unpublish");
  expect((await scored.get()).data.results?.[0]?.votes).toBe(1);
  await expect(scored.act("vote", vote, makers[0])).rejects.toMatchObject(denied);
});

it("删除已关闭作品来源不公开旧材料，保留有效票数但不恢复已撤作品", async () => {
  const { host, service, eventId, makers, visitor, create, action } = room();
  const board = await service.create(host, eventId, { kind: "board" });
  const { act, get } = await create(
    { source: "entries", scoring: "audience" },
    { entries: board.id },
  );
  for (const [index, title] of ["古城", "街角"].entries())
    await action(makers[index]!, board.id, "submit", { title, summary: "不复制的介绍", url: "" });
  const ids = (await get()).data.entries.map((row) => row.id);
  for (const entry_id of ids) await act("vote", { entry_id, on: true }, visitor);
  await action(host, board.id, "remove", { entry_id: ids[1] });
  await service.update(host, eventId, board.id, { version: 0, open: false });
  await service.remove(host, eventId, board.id.toUpperCase());
  const match = await get();
  expect(match).toMatchObject({
    open: false,
    config: { source: "manual", entrants: [{ id: ids[0] }] },
  });
  expect(JSON.stringify(match)).not.toContain("不复制的介绍");
  expect((await get(visitor)).data.entries).toEqual([]);
  expect(match.data.results?.[0]?.votes).toEqual(1);
  await expect(
    service.update(host, eventId, match.id, {
      version: match.version,
      config: {
        ...match.config,
        entrants: [...match.config.entrants!, { id: ids[1], title: "复用旧编号" }],
      },
    }),
  ).rejects.toMatchObject(conflict);
});

it("收回名单权限后，参赛者、评委和助手都收不到名单、计数或名次，主办方本人仍可管理", async () => {
  const { judge, visitor, create, gate, host, admissions } = room();
  const { act, get } = await create({ source: "members", scoring: "combined", judges: [judge] });
  const participant = await get(visitor);
  const id = participant.data.entries.find((row) => row.mine)!.id;
  const score = () =>
    act("score", { entry_id: id, scores: { [participant.config.criteria[0]!.id]: 8 } }, judge);
  const vote = () => act("vote", { entry_id: id, on: true }, judge);
  const checkHidden = async () => {
    for (const view of [await get(visitor), await get(judge), await get(host, "assistant")]) {
      expect(view.data).toEqual({
        entries: [],
        results: null,
        published_at: null,
        my_scores: {},
        my_votes: [],
        is_judge: false,
      });
      expect(JSON.stringify(view)).not.toContain("参赛人");
      expect(JSON.stringify(view)).not.toContain(id);
    }
  };
  const count = admissions.size - 1;
  expect((await get(host, "assistant")).data).toMatchObject({ entry_count: count, entries: [] });
  gate.people_visibility = "organizer";
  await checkHidden();
  await expect(score()).rejects.toMatchObject(denied);
  await expect(vote()).rejects.toMatchObject(denied);
  expect((await get()).data.entries).toHaveLength(count);
  gate.people_visibility = "public";
  await score();
  await vote();
  await act("publish");
  expect((await get(visitor)).data.results?.[0]?.title).toContain("参赛人");
  expect((await get(host, "assistant")).data).toMatchObject({ entry_count: count, results: null });
  gate.people_visibility = "organizer";
  await checkHidden();
  expect((await get()).data.results?.[0]).toMatchObject({ entry_id: id, score: 8, votes: 1 });
});
