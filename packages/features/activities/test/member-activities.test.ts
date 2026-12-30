import { afterEach, expect, it, vi } from "vitest";
import {
  closed,
  availableActivities,
  stageOf,
  parseGaps,
  displayTime,
  activityHref,
} from "../src/activity-state";
import { linkedTeams } from "../src/modules/board/state";
import { validProjectLink } from "../src/teams/project-details";
import { teammateLink } from "../src/modules/team/state";
import { linkedBoard, scoreValues, voteState } from "../src/modules/contest/state";
import type { Team, Contest, Board } from "../src/activity-types";
import type { TeamView } from "@jiaoji/schema";
const limit = "2026-12-27T11:03:00Z";
afterEach(() => vi.useRealTimers());

it("活动时钟正好到截止点就锁定，不再等一次刷新", () => {
  vi.useFakeTimers();
  vi.setSystemTime(Date.parse(limit) - 1);
  expect(closed(true, limit)).toBe(false);
  vi.setSystemTime(Date.parse(limit));
  expect(closed(true, limit)).toBe(true);
  expect(closed(true, "无效时间")).toBe(true);
  expect(closed(false, null)).toBe(true);
});

const base = { id: "one", links: {}, open: true, version: 3, title: "虚构活动" };
const team: TeamView = {
  id: "blue",
  name: "蓝桥队",
  recruiting: "开放地图",
  gaps: ["路线设计"],
  remaining: 1,
  recruitment_open: true,
  leader_id: "lead",
  members: [{ user_id: "lead", display_name: "林禾" }],
};
const teams: Team = {
  ...base,
  kind: "team",
  config: { max_size: 2, closes_at: null },
  data: { teams: [team], my_team_id: team.id, applied: [] },
};
const board: Board = {
  ...base,
  id: "board",
  kind: "board",
  links: { teams: teams.id },
  config: { closes_at: null },
  data: { by_team: true, entries: [] },
};
const other = { id: "project", title: "路线图", by: "白队", track: "", mine: false };
const criteria = [
  { id: "a", name: "实用性", max: 10 },
  { id: "b", name: "表达", max: 8 },
];
const contest: Contest = {
  ...base,
  id: "judge",
  kind: "contest",
  links: { entries: "board" },
  config: { tracks: [], criteria, judges: [], audience_votes: 1, closes_at: null },
  data: {
    is_judge: true,
    my_scores: {},
    my_votes: [],
    published_at: null,
    entries: [other],
    results: null,
  },
};

it("活动未开放、已截止、正常展示均按板块自身的时间而定", () => {
  const start = Date.parse(limit);
  const upcoming = { ...board, config: { opens_at: limit, closes_at: null } };
  expect(stageOf(upcoming, false, start - 1)).toBe("upcoming");
  expect(stageOf(upcoming, false, start)).toBe("active");
  expect(stageOf({ ...upcoming, open: false }, false, start)).toBe("closed");
  expect(stageOf({ ...board, config: { closes_at: limit } }, false, start)).toBe("past");
  expect(stageOf(board, true, start)).toBe("ended");
  expect(displayTime(limit, "Asia/Shanghai", false)).toBe("19:03");
  expect(displayTime(limit, "Europe/London", false)).toBe("11:03");
});
it("关闭板块不提供入口，只留下本人已撤下队伍的退出路径", () => {
  const closedTeam = { ...teams, open: false };
  expect(availableActivities([closedTeam, board, contest], "team")).toEqual([]);
  const hidden = {
    ...team,
    hidden: true,
    remaining: 0,
    recruitment_open: false,
    gaps: [],
    name: "已撤下队伍",
  };
  const item = {
    ...closedTeam,
    data: { ...teams.data, teams: [hidden, { ...team, id: "outside" }] },
  };
  expect(availableActivities([item, board])).toEqual([board]);
  expect(availableActivities([item], "team")).toEqual([]);
  expect(availableActivities([item], "team", "wrong")).toEqual([]);
  expect(availableActivities([item, { ...teams, id: "other" }], "team", item.id)).toMatchObject([
    { data: { teams: [hidden] } },
  ]);
  expect(availableActivities([board, contest], "contest")).toEqual([contest]);
});

it("队伍找人只向在本队、有缺口且仍接受加入的成员开放", () => {
  expect(teammateLink("event", teams, team, false)).toBe(
    "/discover?event=event&via=team&activity=one&team=blue",
  );
  for (const change of [
    { hidden: true },
    { gaps: [] },
    { recruitment_open: false },
    { remaining: 0 },
    { id: "other" },
  ]) {
    expect(teammateLink("event", teams, { ...team, ...change }, false)).toBeNull();
  }
  expect(teammateLink("event", teams, team, true)).toBeNull();
  expect(teammateLink("event", { ...teams, open: false }, team, false)).toBeNull();
});
it("团队交件和打分只跟随绑定的上游，不选别场的第一块", () => {
  const items = [{ ...teams, id: "another" }, { ...board, id: "other" }, teams, board, contest];
  expect(linkedTeams(board, items)).toBe(teams);
  expect(linkedBoard(contest, items)).toBe(board);
  expect(linkedBoard(contest, [{ ...board, open: false }])).toBeUndefined();
  expect(activityHref("abc", board, other.id)).toBe("/e/abc?activity=board&target=project#board");
});
it("缺口先去空白再去重，保留顺序和服务端限制", () => {
  expect(parseGaps(" 设计、地图\n设计 , 试走者，")).toEqual({
    gaps: ["设计", "地图", "试走者"],
    error: "",
  });
  expect(parseGaps("a".repeat(31)).error).not.toBe("");
  expect(parseGaps("a,b,c,d,e,f,g,h,i").error).not.toBe("");
  expect(parseGaps("a,b,c,d,e,f,g,h,a").error).toBe("");
});
it("作品链接可留空或填网页，不接受登录信息与脚本链接", () => {
  expect(validProjectLink("")).toBe(true);
  expect(validProjectLink("https://example.org/demo?demo=1")).toBe(true);
  for (const value of [
    "javascript:void(0)",
    "https://demo@example.org/",
    "//example.org",
    "file:///demo",
    "不完整",
  ]) {
    expect(validProjectLink(value)).toBe(false);
  }
});
it("评分允许零分，漏项、非整数或超限不能提交", () => {
  expect(scoreValues(criteria, { a: "0", b: "8" })).toEqual({ a: 0, b: 8 });
  for (const b of ["", "1.5", "  ", "-1", "9", "1e1"]) {
    expect(scoreValues(criteria, { a: "0", b })).toBeNull();
  }
  expect(scoreValues(criteria, { a: "10" })).toBeNull();
});
it("票额用完只保留撤回，不能自投或在公布后调整票数", () => {
  const voted = { ...contest, data: { ...contest.data, my_votes: [other.id] } };
  expect(voteState(voted, other, false)).toMatchObject({
    voted: true,
    remaining: 0,
    enabled: true,
  });
  expect(voteState(voted, { ...other, id: "next" }, false).enabled).toBe(false);
  expect(voteState(contest, { ...other, mine: true }, false).visible).toBe(false);
  expect(
    voteState({ ...contest, data: { ...contest.data, published_at: limit } }, other, false).visible,
  ).toBe(false);
});
it("活动结束后投票关闭，评委仍以比赛截止时间为准", () => {
  expect(stageOf(contest, true)).toBe("active");
  expect(voteState(contest, other, true).visible).toBe(false);
  const at = Date.parse(limit);
  expect(stageOf({ ...contest, config: { ...contest.config, closes_at: limit } }, true, at)).toBe(
    "past",
  );
});

it("首页关闭的组队不展示旧入口和同场他队，只允许退出被撤下的本人队伍", () => {
  const current = {
    ...teams,
    data: {
      ...teams.data,
      teams: [
        { ...team, hidden: true, name: "已撤下队伍" },
        { ...team, id: "other" },
      ],
    },
  };
  expect(availableActivities([teams, board, contest], "team", teams.id, true)).toEqual([]);
  const only = availableActivities([current], "team", current.id, true);
  expect(only).toHaveLength(1);
  expect(only[0]).toMatchObject({
    open: false,
    title: "已撤下的招募",
    data: { teams: [{ id: team.id, hidden: true }], applied: [] },
  });
});
