import { createElement } from "react";
import { expect, it } from "vitest";
import type { EntryView, TeamView } from "@jiaoji/schema";
import type { Board, Team } from "../src/activity-types";
import { BoardSettings } from "../src/modules/board/settings";
import {
  boardMode,
  changeBoardMode,
  entrySelection,
  selectionChanged,
  submissionTargets,
  withdrawal,
} from "../src/modules/board/state";
import { at, base, render } from "./outcome-samples";

const solo: EntryView = {
  id: "personal",
  title: "窗外",
  summary: "",
  by: "小河",
  url: "",
  team_id: null,
  mine: true,
  updated_at: at,
  members: [],
  gaps: [],
};
const team: TeamView = {
  id: "river",
  name: "河岸",
  recruiting: "",
  gaps: [],
  remaining: 1,
  recruitment_open: true,
  leader_id: "other",
  members: [],
};
const group: EntryView = { ...solo, id: "together", team_id: team.id, by: team.name };
const teams: Team = {
  ...base,
  id: "group",
  kind: "team",
  config: { closes_at: null, max_size: 3 },
  data: { teams: [team], my_team_id: team.id, applied: [] },
};
const mixed: Board = {
  ...base,
  kind: "board",
  links: { teams: teams.id },
  config: { closes_at: null, opens_at: at, allow_solo: true },
  data: { entries: [solo, group], by_team: true, allow_solo: true },
};

it("混合模式按本人和当前队伍分别找作品，顺序、他人作品和其他板块不能改变编辑目标", () => {
  for (const entries of [
    [solo, group],
    [group, solo],
  ]) {
    const activity = {
      ...mixed,
      data: { ...mixed.data, entries: [{ ...solo, mine: false, id: "another" }, ...entries] },
    };
    const choices = submissionTargets(activity, [{ ...teams, id: "another" }, teams]);
    expect(choices.mine).toBe(group);
    expect(choices.personal).toBe(solo);
    expect(choices.missing).toBe(false);
    const unassigned = submissionTargets(activity, []);
    expect(unassigned.mine).toBe(solo);
    expect(unassigned.personal).toBeUndefined();
    expect(unassigned.missing).toBe(false);
  }
});

it("未组队和队伍已撤下不能交组队赛，混合只留个人，入队后不拿个人作品预填团队", () => {
  const hidden = { ...teams, data: { ...teams.data, teams: [{ ...team, hidden: true }] } };
  const onlyTeams = { ...mixed, data: { by_team: true, entries: [] } };
  expect(submissionTargets(onlyTeams, []).missing).toBe(true);
  expect(submissionTargets(onlyTeams, [hidden]).missing).toBe(true);
  expect(submissionTargets(mixed, [hidden]).mine).toBe(solo);
  const fresh = { ...mixed, data: { ...mixed.data, entries: [solo] } };
  expect(submissionTargets(fresh, [teams])).toMatchObject({ mine: undefined, personal: solo });
});

it("账号、当前队伍、作品和版本一起核对，编辑时撤回重交或调整模式要重新确认", () => {
  const before = entrySelection(mixed, team.id, solo);
  expect(selectionChanged(before, entrySelection(mixed, team.id, solo))).toBe(false);
  for (const current of [
    entrySelection(mixed, undefined, solo),
    entrySelection(mixed, team.id, { ...solo, id: "replacement" }),
    entrySelection(mixed, team.id, { ...solo, updated_at: "later" }),
    entrySelection({ ...mixed, version: 4 }, team.id, solo),
    entrySelection(mixed, team.id),
  ])
    expect(selectionChanged(before, current)).toBe(true);
  expect(withdrawal(team.id, "member", solo)).toEqual({
    expected_user_id: "member",
    expected_team_id: team.id,
    entry_id: solo.id,
    expected_updated_at: at,
  });
});

it("现场切换提交单位一次保存连接和规则，保留时间。有作品时显示实际选择，不能再换", () => {
  expect(boardMode(mixed)).toBe("either:group");
  for (const mode of ["", "team:group", "either:group"]) {
    const patch = changeBoardMode(mixed, mode);
    expect(patch.links).toEqual(mode ? mixed.links : {});
    expect(patch.config).toEqual({ ...mixed.config, allow_solo: mode.startsWith("either") });
    expect(boardMode({ ...mixed, ...patch })).toBe(mode);
  }
  const html = render(
    createElement(BoardSettings, {
      eventId: "day",
      activity: mixed,
      teams: [teams],
      busy: false,
      run: async () => true,
    }),
  );
  expect(html).toMatch(/<select disabled/);
  expect(html).toMatch(/value="either:group" selected/);
  expect(html).toContain("已有作品");
  expect(html).toContain("个人作品仍归本人");
});

it("主办方看不到作品时也提醒离场记录可能保留，不宣称一定可以切换", () => {
  const html = render(
    createElement(BoardSettings, {
      eventId: "day",
      activity: { ...mixed, data: { ...mixed.data, entries: [] } },
      teams: [teams],
      busy: false,
      run: async () => true,
    }),
  );
  expect(html).toContain("目前没有可见作品");
  expect(html).not.toMatch(/<select disabled/);
  expect(html).toContain("已离场成员的作品也算交件记录");
});

it("旧作者都离场后，即使列表为空也禁用提交方式，并保留原选择", () => {
  const data = { ...mixed.data, entries: [], submissions_locked: true };
  const html = render(
    createElement(BoardSettings, {
      eventId: "day",
      activity: { ...mixed, data },
      teams: [teams],
      busy: false,
      run: async () => true,
    }),
  );
  expect(html).toMatch(/<select disabled/);
  expect(html).toMatch(/value="either:group" selected/);
  expect(html).toContain("目前没有可见作品");
  expect(html).toContain("不能再更改提交方式");
  expect(html).not.toContain("选择后立即生效");
});
