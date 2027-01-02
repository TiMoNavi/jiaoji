import { CheckinConfig, BoardConfig, ContestConfig, ScheduleConfig } from "@jiaoji/schema";
import { fixture } from "../activity-fixtures.mjs";
import { accounts } from "./stage.mjs";

function sessions(state) {
  const items = new Map();
  for (const { home } of Object.values(state.events)) {
    const { current, next, previous, upcoming = [] } = home.schedule;
    for (const point of [current, next, previous, ...upcoming].filter(Boolean)) {
      items.set(point.target_id, { ...point, id: point.target_id, description: "" });
    }
  }
  return ScheduleConfig.parse({ items: [...items.values()] });
}

// 复用现场页面测试的活动结构与虚构角色，签到、队伍、作品都从空记录开始。
export function venue(state) {
  const data = fixture(state.event.home);
  const { agenda, checkin, team, projects, contest, tasks, lottery } = data;
  const { phases } = state.event.home;
  agenda.title = "主会场日程";
  agenda.config = sessions(state);
  agenda.data = { favorites: [], conflicts: [] };
  checkin.title = "东门签到";
  checkin.links = {};
  checkin.config = CheckinConfig.parse({ item_id: null, opens_at: phases[1].starts_at });
  checkin.data = { checked_in_at: null };
  team.data.teams = [];
  projects.config = BoardConfig.parse({
    opens_at: phases[2].starts_at,
    closes_at: phases[3].starts_at,
  });
  contest.config = ContestConfig.parse({
    ...contest.config,
    tracks: [],
    judges: [accounts.judge.id],
    opens_at: phases[3].starts_at,
  });
  contest.data.is_judge = false;
  tasks.title = "现场打卡";
  lottery.config.prizes[0].name = "创客笔记本";
  data.list.items = [agenda, checkin, team, projects, contest, tasks, lottery];
  state.activities = (role) => views(data, role, state);
  return data;
}

function views(data, role, state) {
  const items = structuredClone(data.list.items);
  const gate = items.find((item) => item.kind === "checkin");
  if (role === "host") {
    const at = gate.data.checked_in_at;
    const present = at ? [{ user_id: accounts.member.id, at, by: "scan", source: "scan" }] : [];
    const expected = 2 + Number(state.membership === "active") + Number(!!state.rival);
    gate.data = { checked_in_at: null, present, expected };
  }
  return items;
}
