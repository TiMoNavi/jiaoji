import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { randomUUID } from "node:crypto";
import { beforeAll, afterEach, expect, it, vi } from "vitest";
import type { ActivityView, TeamView, EntryView } from "@jiaoji/schema";
import { ActivityPanel } from "@jiaoji/feature-activities/activity-panel";
import { posterPath } from "@jiaoji/web-kit/poster";
import { loadPages } from "../../../packages/features/activities/src/module-pages";
type Team = Extract<ActivityView, { kind: "team" }>;
type Board = Extract<ActivityView, { kind: "board" }>;
type Contest = Extract<ActivityView, { kind: "contest" }>;
const snapshot = vi.hoisted(() => ({ items: [] as ActivityView[], role: "member", error: "" }));
vi.mock("../../../packages/features/activities/src/activity-api", () => ({
  useActivities: () => ({ ...snapshot, participant: true, onsite: false }),
}));
const eventId = randomUUID();
const code = "MAP234";
const origin = "https://site.invalid";
function visit(path: string) {
  const location = new URL(path, origin);
  vi.stubGlobal("location", location);
  vi.stubGlobal("window", { location });
}
afterEach(() => {
  vi.unstubAllGlobals();
  snapshot.error = "";
  snapshot.role = "member";
});

const base = { title: "第一场", open: true, version: 1, links: {} };
const member = { user_id: "self", display_name: "纸鸢" };
const team: TeamView = {
  id: randomUUID(),
  name: "纸灯队",
  recruiting: "找做灯罩的伙伴",
  gaps: [],
  remaining: 1,
  recruitment_open: true,
  leader_id: member.user_id,
  members: [member],
};
const other = { ...team, id: "b", name: "纸船队" };
const teams: Team = {
  ...base,
  id: randomUUID(),
  kind: "team",
  config: { max_size: 2, closes_at: null },
  data: { teams: [other, team], my_team_id: team.id, applied: [] },
};
const entry: EntryView = {
  id: randomUUID(),
  title: "纸艺灯",
  summary: "试试手工",
  gaps: [],
  url: "",
  by: "纸灯队",
  team_id: team.id,
  members: [member],
  updated_at: "2026-01-01T12:00:00Z",
  mine: false,
};
const board: Board = {
  ...base,
  id: randomUUID(),
  kind: "board",
  links: { teams: teams.id },
  config: { closes_at: null },
  data: { by_team: true, entries: [entry, { ...entry, id: "other", title: "手工船" }] },
};
const contest: Contest = {
  ...base,
  id: "contest",
  kind: "contest",
  links: { teams: teams.id },
  config: {
    source: "teams",
    tracks: [],
    criteria: [],
    judges: [],
    audience_votes: 1,
    closes_at: null,
  },
  data: {
    is_judge: false,
    my_scores: {},
    my_votes: [],
    published_at: null,
    entries: [],
    results: null,
  },
};
beforeAll(async () => {
  await loadPages("team");
  await loadPages("board");
});

it.each([
  [true, false],
  [false, false],
  [true, true],
  [false, true],
])("同一组队关联两作品两比赛，队员 %s、主办方 %s 的入口分别按目标去重", (mine, organizer) => {
  const projects = [board, { ...board, id: "other-board" }];
  const contests = [contest, { ...contest, id: "other-contest" }];
  const closed = { ...contest, id: "closed", open: false };
  const elsewhere = { ...board, id: "unrelated", links: { teams: "unrelated" } };
  const activity = { ...teams, data: { ...teams.data, my_team_id: mine ? team.id : null } };
  snapshot.items = [activity, ...projects, ...contests, closed, elsewhere];
  snapshot.role = organizer ? "organizer" : "member";
  visit("/e/" + code + "?activity=" + activity.id + "#team");
  const page = renderToStaticMarkup(
    createElement(ActivityPanel, { eventId, code, kind: "team", preferredId: activity.id }),
  );
  const links = [...page.matchAll(/href="([^"]+)"/gu)].map((m) => m[1]);
  const count = (item: ActivityView) =>
    links.filter((href) => href === "/e/" + code + "?activity=" + item.id + "#" + item.kind).length;
  for (const item of contests) expect(count(item)).toBe(1);
  for (const item of projects) expect(count(item)).toBe(mine ? 1 : 0);
  for (const item of [closed, elsewhere]) expect(count(item)).toBe(0);
});

function scan(
  source: Team | Board,
  target: string,
  items: ActivityView[],
  preferredId = source.id,
  exitOnly = false,
) {
  snapshot.items = items;
  visit(posterPath(code, { kind: source.kind, activity: source.id, target }));
  return renderToStaticMarkup(
    createElement(ActivityPanel, { eventId, code, kind: source.kind, preferredId, exitOnly }),
  );
}
const expired = "这张海报已失效";

it("后一次读取发现关闭、撤下、移除或实例替换时不显示同类、不走退出、不回到完整列表", () => {
  const another = { ...teams, id: "unrelated" };
  const valid = scan(teams, team.id, [another, teams]);
  expect(valid).toContain(team.name);
  expect(valid).not.toContain(other.name);
  const hidden = { ...team, hidden: true };
  for (const rows of [[other, hidden], [other], [], [other, team, team]]) {
    const invalid = scan(teams, team.id, [
      { ...teams, data: { ...teams.data, teams: rows } },
      another,
    ]);
    expect(invalid).toContain(expired);
    expect(invalid).not.toMatch(/纸船队|纸灯队|退出队伍|建一支队伍/);
  }
  expect(scan(teams, team.id, [another])).toContain(expired);
  expect(scan(teams, team.id, [another, { ...teams, open: false }])).toContain(expired);
  expect(scan(teams, team.id, [another, teams], another.id)).toContain(expired);
  expect(scan(teams, team.id, [teams], teams.id, true)).toContain(expired);
});

it("作品只保留指定对象，未开放和撤回后只有失效提示", () => {
  const page = scan(board, entry.id, [board]);
  expect(page).toContain(entry.title);
  expect(page).not.toMatch(/手工船|全部作品/);
  const later = { ...board, config: { ...board.config, opens_at: "2099-01-01T12:00:00Z" } };
  const removed = { ...board, data: { ...board.data, entries: board.data.entries.slice(1) } };
  for (const changed of [later, removed]) {
    const invalid = scan(board, entry.id, [changed, { ...board, id: "unrelated" }]);
    expect(invalid).toContain(expired);
    expect(invalid).not.toMatch(/手工船|全部作品|已交件|纸艺灯/);
  }
});

it("主办方关闭找人后保留队伍和缺口，隐藏推荐入口", () => {
  const leader = { ...team, gaps: ["搭灯棚"] };
  snapshot.items = [{ ...teams, data: { ...teams.data, teams: [leader] } }];
  visit("/e/" + code + "?activity=" + teams.id + "#team");
  function view(peopleEnabled?: boolean) {
    return renderToStaticMarkup(
      createElement(ActivityPanel, {
        eventId,
        code,
        kind: "team",
        preferredId: teams.id,
        peopleEnabled,
      }),
    );
  }
  expect(view()).toContain("按缺口找队友");
  expect(view(true)).toContain("按缺口找队友");
  const closed = view(false);
  expect(closed).toContain(leader.name);
  expect(closed).toContain("搭灯棚");
  expect(closed).not.toContain("按缺口找队友");
});
