import { randomUUID } from "node:crypto";
import { expect, it, vi, afterEach, beforeEach } from "vitest";
import {
  EMPTY_EVENT_INFO,
  type ActivityList,
  type PublicEvent,
  type EntryView,
  type TeamView,
} from "@jiaoji/schema";
import { posterPath } from "@jiaoji/web-kit/poster";
import type { Team, Board } from "../src/activity-types";
import { posterContent, readPoster } from "../src/poster/read";
import { teamPoster } from "../src/modules/team/poster";
import { projectPoster } from "../src/modules/board/poster";

const code = "MAP234";
const eventId = randomUUID();
const self = { user_id: randomUUID(), display_name: "旧名字不能印" };
const peer = { user_id: randomUUID(), display_name: "未签名的人" };
const approved = { ...self, display_name: "林禾" };
const fake = { user_id: randomUUID(), display_name: "已离队的人" };
const team: TeamView = {
  id: randomUUID(),
  name: "纸灯队",
  idea: "一张纸折出一盏灯",
  progress: "第一盏已经亮了",
  recruiting: "微信号 paper123",
  gaps: ["灯罩设计", "QQ号:2345678"],
  leader_id: self.user_id,
  remaining: 1,
  recruitment_open: true,
  members: [self, peer],
  poster_members: [approved, fake],
  applicants: [{ ...fake, note: "报名回答" }],
};
const project: EntryView = {
  id: randomUUID(),
  title: "纸灯",
  tagline: "点亮晚归路",
  progress: "样品已完成",
  summary: "https://paper.invalid/作品",
  gaps: ["改良电源"],
  url: "https://paper.invalid/保密",
  by: "私人昵称",
  team_id: team.id,
  members: [self, peer],
  poster_members: [approved],
  mine: true,
  updated_at: "2026-08-01T12:00:00Z",
  contributions: [
    { user_id: self.user_id, description: "画图" },
    { user_id: peer.user_id, description: "未授权分工" },
  ],
};
const base = { open: true, version: 1, links: {}, title: "同名入口" };
const teams: Team = {
  ...base,
  kind: "team",
  id: randomUUID(),
  config: { closes_at: null, max_size: 3 },
  data: { teams: [team], my_team_id: team.id, applied: [] },
};
const board: Board = {
  ...base,
  kind: "board",
  id: randomUUID(),
  config: { closes_at: null },
  data: { entries: [project], by_team: true },
};
const event: PublicEvent = {
  code,
  viewer: { event_id: eventId, state: "active", duties: [], role: "member" },
  info: { ...EMPTY_EVENT_INFO, title: "河畔手作节", location: "一楼大厅" },
  registration: "open",
  join_policy: "approval",
  people_visibility: "members",
  announcement: "活动群号",
  full: false,
  join_deadline: null,
  settings: { plaza: { enabled: false, posting: "organizer" }, album: { enabled: false } },
};
const list: ActivityList = {
  participant: true,
  role: "member",
  onsite: false,
  items: [teams, board],
};
const subject = { eventId, code, timeZone: "Asia/Shanghai", userId: self.user_id };
const teamInput = {
  ...subject,
  adapter: teamPoster,
  target: { kind: teams.kind, activity: teams.id, target: team.id },
};
const projectInput = {
  ...subject,
  adapter: projectPoster,
  target: { kind: board.kind, activity: board.id, target: project.id },
};
const origin = "https://site.invalid";
beforeEach(() => {
  vi.stubGlobal("window", { location: { origin } });
  vi.stubGlobal("document", {});
});
afterEach(() => vi.unstubAllGlobals());

it("团队只用有效署名，其他成员按人数，姓名、联系方式、申请和跨队成员均不入图", () => {
  const source = posterContent(teamInput, event, list);
  expect(source).toMatchObject({
    host: "team",
    total: 2,
    values: {
      name: "纸灯队",
      idea: team.idea,
      progress: team.progress,
      recruiting: "",
      headcount: "已经有 2 人，还缺 1 人",
      event_title: "河畔手作节",
      vacancies: "还缺 1 人",
    },
    lists: { gaps: ["缺：灯罩设计"] },
    credits: [{ name: approved.display_name }],
    links: { target: origin + posterPath(code, teamInput.target) },
    vacancies: ["灯罩设计"],
  });
  expect(JSON.stringify(source)).not.toMatch(
    /报名回答|微信|paper123|2345678|旧名字|未签名|已离队|群号/,
  );
  expect(source.links.target).not.toContain(self.user_id);
  const none = { ...team, poster_members: undefined };
  const old = { ...teams, data: { ...teams.data, teams: [none] } };
  expect(posterContent(teamInput, event, { ...list, items: [old] })).toMatchObject({
    credits: [],
    total: 2,
  });
});

it("个人项目和队伍作品都只用在册授权昵称和本人分工，不读取原作者、未同意分工或外部图片", () => {
  for (const team_id of [team.id, null]) {
    const changed = { ...board, data: { ...board.data, entries: [{ ...project, team_id }] } };
    const source = posterContent(projectInput, event, { ...list, items: [changed] });
    expect(source).toMatchObject({
      host: "project",
      total: 2,
      credits: [{ name: approved.display_name, work: "画图" }],
      values: {
        title: "纸灯",
        tagline: "点亮晚归路",
        progress: "样品已完成",
        location: "一楼大厅",
        summary: "",
      },
      links: { target: origin + posterPath(code, projectInput.target) },
    });
    expect(JSON.stringify(source)).not.toMatch(/未授权|私人昵称|未签名|旧名字|paper.invalid/);
  }
});

it("撤回或更换同名授权人都会改变签名，离队和含联系方式的旧昵称也不能重新入图", () => {
  const render = (poster_members: TeamView["poster_members"]) => {
    const item = { ...teams, data: { ...teams.data, teams: [{ ...team, poster_members }] } };
    return posterContent(teamInput, event, { ...list, items: [item] });
  };
  const old = render([approved]);
  const replacement = render([{ ...peer, display_name: approved.display_name }]);
  expect(replacement.credits).toEqual(old.credits);
  expect(replacement.revision).not.toBe(old.revision);
  expect(render([]).credits).toEqual([]);
  expect(render([{ ...self, display_name: "VX:paper456" }, fake]).credits).toEqual([]);
});

it("团队和项目都只允许当前署名上的账号头像入口，其他成员和外部地址不入图", () => {
  const avatar = "/api/avatars/maple-art?v=1700000000123";
  const unrelated = { ...fake, avatar_url: "/api/avatars/not-here?v=123" };
  const sources = (avatar_url: string) => {
    const poster_members = [{ ...approved, avatar_url }, unrelated];
    const group = { ...teams, data: { ...teams.data, teams: [{ ...team, poster_members }] } };
    const work = { ...board, data: { ...board.data, entries: [{ ...project, poster_members }] } };
    const latest = { ...list, items: [group, work] };
    return [posterContent(teamInput, event, latest), posterContent(projectInput, event, latest)];
  };
  for (const source of sources(avatar)) {
    expect(source.credits).toMatchObject([{ name: "林禾", avatar }]);
    expect(JSON.stringify(source)).not.toContain("not-here");
  }
  for (const path of [
    "https://outside.invalid/a.png",
    "/api/avatars/maple-art?foo=bar",
    "/api/events/a",
    "data:image/png;base64,a",
  ]) {
    for (const source of sources(path)) expect(source.credits?.[0]?.avatar).toBeUndefined();
  }
});

it("被撤下、已满员、已截止、切到同类另一实例、丢失本人身份均拒绝招募海报", () => {
  const invalid = [
    { ...teams, open: false },
    { ...teams, id: randomUUID() },
    { ...teams, data: { ...teams.data, my_team_id: randomUUID() } },
    { ...teams, config: { ...teams.config, closes_at: "2000-01-01T12:00:00Z" } },
    ...[
      { hidden: true },
      { remaining: 0 },
      { recruitment_open: false },
      { members: [peer] },
      { name: "WX:paper654" },
    ].map((change) => ({ ...teams, data: { ...teams.data, teams: [{ ...team, ...change }] } })),
  ];
  for (const item of invalid)
    expect(() => posterContent(teamInput, event, { ...list, items: [item] })).toThrow();
});

it("同一个项目编号也要复核活动和登录身份、邀请码、本人交件和开放情况", () => {
  for (const change of [
    { code: "MAP235" },
    { status: "cancelled" as const },
    { status: "draft" as const },
    { cancellation: { at: "2030-01-01T00:00:00Z", reason: "场地关闭" } },
    { viewer: null },
    { viewer: { ...event.viewer!, event_id: randomUUID() } },
    { viewer: { ...event.viewer!, state: "pending" as const } },
  ]) {
    expect(() => posterContent(projectInput, { ...event, ...change }, list)).toThrow();
  }
  expect(() => posterContent(projectInput, event, { ...list, participant: false })).toThrow();
  for (const entries of [
    [],
    [project, project],
    [{ ...project, mine: false }],
    [{ ...project, members: [peer] }],
  ]) {
    const item = { ...board, data: { ...board.data, entries } };
    expect(() => posterContent(projectInput, event, { ...list, items: [item] })).toThrow();
  }
  const locked = { ...board, config: { ...board.config, opens_at: "2099-01-01T12:00:00Z" } };
  expect(() => posterContent(projectInput, event, { ...list, items: [locked] })).toThrow();
});

it("真实读取函数每次另查邀请码、在场状态和授权，换号、撤回、失联、取消都不给旧图", async () => {
  let user = self.user_id;
  let current = list;
  let switchAccount = false;
  const fetcher = vi.fn(async (path: string, options: RequestInit) => {
    expect(options.cache).toBe("no-store");
    expect(options.signal).toBeTruthy();
    if (path === "/api/account/me") return Response.json({ id: user });
    if (path === "/api/invites/" + code) return Response.json(event);
    if (path === "/api/events/" + eventId + "/activities") {
      if (switchAccount) user = peer.user_id;
      return Response.json(current);
    }
    throw Error("不应请求其他信息");
  });
  vi.stubGlobal("fetch", fetcher);
  const task = new AbortController();
  const get = () => readPoster(projectInput, task.signal);
  expect((await get()).credits).toEqual([{ name: "林禾", work: "画图" }]);
  expect(fetcher).toHaveBeenCalledTimes(4);
  const changed = {
    ...board,
    data: { ...board.data, entries: [{ ...project, poster_members: [] }] },
  };
  current = { ...list, items: [changed] };
  expect((await get()).credits).toEqual([]);
  switchAccount = true;
  await expect(get()).rejects.toThrow("登录账号已变化");
  user = self.user_id;
  switchAccount = false;
  fetcher.mockRejectedValueOnce(Error("断开"));
  await expect(get()).rejects.toThrow("网络");
  task.abort();
  await expect(get()).rejects.toThrow();
});
