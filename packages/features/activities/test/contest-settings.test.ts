import { it, expect } from "vitest";
import type { ContestConfig, ContestResult } from "@jiaoji/schema";
import type { Team, Board, Contest } from "../src/activity-types";
import { nextLinks } from "../src/resource-links";
import { resultText, explanation } from "../src/modules/contest/standings";
import { brief } from "../src/manage/model";
import { methodChange, sourceChange } from "../src/modules/contest/choices";
import { recordFor, recordInput, recordFields } from "../src/modules/contest/record";
import { voteState, sourceReady, contestVisible, scoreConfig } from "../src/modules/contest/state";

const shell = { open: true, version: 0, links: {}, title: "一场比赛", id: "competition" };
const teams: Team = {
  ...shell,
  kind: "team",
  id: "blue",
  title: "周末组队",
  config: { max_size: 6, closes_at: null },
  data: { teams: [], my_team_id: null, applied: [] },
};
const board: Board = {
  ...shell,
  kind: "board",
  id: "photo",
  title: "摄影作品",
  config: { closes_at: null },
  data: { by_team: false, entries: [] },
};
const object = { id: "entry", title: "云杉队", by: "", mine: false, track: "" };
const result: ContestResult = {
  entry_id: object.id,
  title: object.title,
  by: "",
  track: "",
  judged_by: 0,
  votes: 0,
  score: null,
  rank: null,
};
const config: ContestConfig = {
  tracks: [],
  judges: [],
  criteria: [{ id: "criterion", name: "总分", max: 10 }],
  audience_votes: 3,
  closes_at: null,
};
const contest: Contest = {
  ...shell,
  kind: "contest",
  config,
  links: { entries: board.id },
  data: {
    entries: [object],
    results: null,
    published_at: null,
    is_judge: false,
    my_votes: [],
    my_scores: {},
  },
};
const direct: Contest = {
  ...contest,
  links: { teams: teams.id },
  config: { ...config, source: "teams", scoring: "manual" },
};

it("无作品时可办队伍赛，无队伍时可办照片赛，没有匹配的板块就不擅自连线", () => {
  expect(sourceChange(config, [teams], "teams")).toMatchObject({
    links: { teams: teams.id },
    config: { source: "teams" },
  });
  expect(sourceChange(config, [board], "entries").links).toEqual({ entries: board.id });
  for (const source of ["manual", "members"] as const)
    expect(sourceChange(config, [board, teams], source).links).toEqual({});
  expect(sourceChange(config, [teams], "entries").links).toEqual({});
  expect(sourceChange(config, [teams, { ...teams, id: "another" }], "teams").links).toEqual({});
  expect(
    sourceChange({ ...config, entrants: [{ id: "old", title: "旧成员" }] }, [teams], "teams")
      .config,
  ).not.toHaveProperty("entrants");
});

it("按配置的来源跳转，区分同名比赛和同名板块，来源错配或关闭时不提供入口", () => {
  const same = { ...direct, id: "another" };
  expect(nextLinks([teams, direct, same, contest], teams.id).map((item) => item.label)).toEqual([
    "一场比赛 1 · 查看比赛",
    "一场比赛 2 · 查看比赛",
  ]);
  expect(nextLinks([teams, { ...direct, open: false }], teams.id)).toEqual([]);
  expect(nextLinks([{ ...teams, open: false }, direct], teams.id)).toEqual([]);
  expect(nextLinks([teams, { ...direct, links: { entries: teams.id } }], teams.id)).toEqual([]);
  expect(nextLinks([board, direct, contest], board.id)[0]?.item).toBe(contest);
  expect(sourceReady(direct, [teams])).toBe(true);
  expect(sourceReady(direct, [{ ...teams, open: false }])).toBe(false);
});

it("转为按票数排名自动补足最小票额，手录和单独评委模式均不显示投票", () => {
  const vote = methodChange({ ...config, audience_votes: 0, judges: ["one"] }, "audience");
  expect(vote.audience_votes).toBe(1);
  expect(vote.judges).toEqual([]);
  expect(() => scoreConfig(vote, "", vote.criteria, 0)).toThrow(/至少/);
  expect(voteState(direct, object, false).visible).toBe(false);
  expect(
    voteState({ ...contest, config: methodChange(config, "jury") }, object, false).visible,
  ).toBe(false);
  expect(voteState({ ...contest, config: vote }, object, false).visible).toBe(true);
});

it("手录保留零分、小数、独立名次或比分，空表和越界值不能提交", () => {
  const entry_id = "cloud";
  const empty = recordFields(entry_id);
  for (const row of [
    { score: 0 },
    { score: 10.5 },
    { scoreline: "62 比 57" },
    { scoreline: "2:1", rank: 1 },
  ]) {
    const saved = { entry_id, ...row };
    expect(recordInput(recordFields(entry_id, saved))).toEqual(saved);
  }
  for (const row of [
    {},
    { score: "-1" },
    { rank: "0" },
    { rank: "1.2" },
    { scoreline: "胜" },
    { rank: "99999" },
    { score: "Infinity" },
  ])
    expect(recordInput({ ...empty, ...row })).toBeNull();
});

it("按方式展示成绩和主办方摘要，手录不虚构评委和胜负，原票分仍分列", () => {
  const line = { ...result, scoreline: "62 比 57", rank: 1 };
  expect(resultText(line, direct.config)).toBe("62 比 57");
  expect(resultText({ ...line, score: 0 }, direct.config)).toBe("62 比 57 · 0 分");
  expect(explanation(direct.config)).not.toContain("评委");
  const vote = methodChange(config, "audience");
  expect(resultText({ ...result, votes: 3 }, vote)).toBe("3 票");
  expect(explanation(vote)).toContain("同票并列");
  const voted = { ...result, judged_by: 2, votes: 7, score: 8.5 };
  expect(resultText(voted, config)).toBe("8.5 分 · 2 位评委 · 7 票");
  expect(resultText(voted, methodChange(config, "jury"))).toBe("8.5 分 · 2 位评委");
  expect(brief({ ...contest, data: { ...contest.data, results: [voted] } })).toContain("7 票");
  expect(brief({ ...direct, data: { ...direct.data, results: [line] } })).toContain("已录 1 项");
});

it("手填或本次入场名单可独立开赛，接来源时不能展示未开放内容", () => {
  for (const source of ["members", "manual"] as const)
    expect(sourceReady({ ...direct, config: { ...config, source }, links: {} }, [])).toBe(true);
  const future = { ...teams, config: { ...teams.config, opens_at: "2099-01-01T00:00:00Z" } };
  expect(sourceReady(direct, [future])).toBe(false);
  expect(sourceReady(direct, [board])).toBe(false);
  expect(sourceReady(contest, [board])).toBe(true);
});

it("按主办方时钟核对比赛和上游的开放范围，关闭后不展示旧项目、附件和名次", () => {
  const opens_at = "2031-05-04T05:00:00Z";
  const opening = Date.parse(opens_at);
  const upcoming = { ...teams, config: { ...teams.config, opens_at } };
  expect(sourceReady(direct, [upcoming], opening - 1)).toBe(false);
  expect(contestVisible(direct, [upcoming], opening)).toBe(true);
  expect(contestVisible({ ...contest, open: false }, [board], opening)).toBe(false);
  expect(
    contestVisible({ ...contest, config: { ...config, opens_at } }, [board], opening - 1),
  ).toBe(false);
  expect(contestVisible({ ...direct, links: { teams: "other" } }, [teams], opening)).toBe(false);
});

it("手录成绩跟随参赛编号，换序和其他参赛者录分不会更改正在编辑的对象", () => {
  const other = { ...object, id: "second", title: "白杨队" };
  const saved = { entry_id: object.id, score: 0, scoreline: "19 比 16" };
  const data = { ...direct.data, entries: [object, other], manual: [saved] };
  const first = recordFor(data, object.id);
  expect(recordInput(first.fields)).toEqual(saved);
  const next = {
    ...data,
    entries: [other, object],
    manual: [{ entry_id: other.id, rank: 1 }, saved],
  };
  expect(recordFor(next, object.id)).toEqual(first);
  expect(recordFor({ ...data, entries: [other] }, object.id).fields.entry_id).toBe(other.id);
  expect(
    recordFor({ ...data, entries: [{ ...object, title: "换名" }] }, object.id).fields,
  ).not.toEqual(first.fields);
  expect(recordFor({ ...data, manual: [{ ...saved, score: 11 }] }, object.id).fields).not.toEqual(
    first.fields,
  );
});

it("主办方实时摘要随评分和票数更新，公布后不把新增的参赛者计入原成绩", () => {
  const previous = { ...result, judged_by: 2, votes: 7, score: 8.5 };
  const next = { ...result, entry_id: "second", votes: 1 };
  expect(brief(contest)).not.toMatch(/票|已评/);
  const data = {
    ...contest.data,
    entries: [object, { ...object, id: "second" }],
    results: [previous, next],
  };
  expect(brief({ ...contest, data })).toBe("2 项参赛 · 已评 1 项 · 8 票");
  const published = { ...data, published_at: "2031-05-04T05:00:00Z", results: [previous] };
  expect(brief({ ...contest, data: published })).toBe("1 项参赛 · 已评 1 项 · 7 票");
  expect(brief({ ...direct, data: { ...published, manual: [] } })).toBe("1 项参赛 · 已录 1 项");
});
