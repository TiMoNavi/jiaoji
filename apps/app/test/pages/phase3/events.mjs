import { ActivityHome, PublicEvent, resolveEventSettings } from "@jiaoji/schema";
import { eventId, invite } from "../fixtures.mjs";
import { field, read, scene, session } from "../../../../api/test/member-home-samples.ts";

// 只替换已入场人员的现场记录。五段文案、可执行动作、状态和推荐方向都由现有首页接口决定。
const papers = "b290659f-f1a4-4d9c-8fd6-f43587a09683";
const locations = ["创客工坊 · 一楼大厅", "滨河书屋 · 折纸室"];
const times = ["00:20", "01:25", "05:20", "08:10", "10:15"];
const at = (time) => "2031-09-16T" + time + ":00.000Z";
const levels = ["empty", "draft", "published", "published", "published"];
const sessionTitles = ["组队交流与选题", "原型搭建与联调", "作品路演", "观众投票与颁奖"];
const alerts = [
  "请从东门入场，凭报名记录领取材料",
  "队伍登记处已移到一楼大厅",
  "工具台已补充连接线和电池盒",
  "请按组别到舞台左侧候场",
  "获奖作品已公布，现场相册开放了",
];

function details(event, casual) {
  const title = casual ? "纸桥漫游会" : "智能硬件黑客松";
  const subtitle = casual ? "用一张纸，搭一座可以通行的桥" : "把想法做成拿在手里的东西";
  return {
    ...event.info,
    title,
    subtitle,
    location: locations[Number(casual)],
    keywords: casual ? ["折纸", "交朋友"] : ["硬件", "产品设计", "原型"],
    description: casual
      ? "两人一组，试试不同的折法哪种桥面更稳。"
      : "从组队到路演，用一天把创意变成可以上手试的原型。",
    organizer_name: casual ? "河岸手作社" : "河岸创客社",
    capacity: casual ? 24 : 120,
    fee: "免费",
    notes: [],
  };
}

function timeline(activityId, index, casual) {
  const names = casual ? ["纸桥破冰", "搭桥练习", "纸桥挑战", "合影留念"] : sessionTitles;
  const hours = ["01:00", "04:00", "07:00", "09:00", "10:00"];
  const items = names.map((name, i) => ({
    ...session(name, "主会场"),
    location: locations[Number(casual)],
    speaker: "",
    activity_id: activityId,
    starts_at: at(hours[i]),
    ends_at: at(hours[i + 1]),
  }));
  const current = index === 4 ? null : (items[index - 1] ?? null);
  const next = items[index] ?? null;
  const previous = index === 4 ? items.at(-1) : (items[index - 2] ?? null);
  return { current, next, previous, upcoming: items.slice(index, index + 2) };
}

function waiting(kind, hour) {
  return { ...field(kind, "upcoming"), opens_at: at(hour), actions: ["view"] };
}

function progress(index, casual) {
  const upcoming = index === 0;
  const finished = index === 4;
  const schedule = field("schedule", finished ? "readonly" : "available");
  const signed = field("checkin", "completed");
  const tasks = {
    ...field("tasks", index > 2 ? "completed" : "available"),
    done: Math.min(index, 3),
    total: 3,
  };
  const prize = finished
    ? { ...field("lottery", "readonly"), actions: ["view", "results"] }
    : waiting("lottery", "09:00");
  if (casual) return [schedule, signed, tasks, prize];
  const team = field("team", index >= 2 ? "completed" : "available");
  team.can_find_teammates = false;
  const board = field("board", index >= 3 ? "readonly" : "available");
  board.submitted = index >= 3;
  board.closes_at = at("07:00");
  const contest = field("contest", finished ? "readonly" : "available");
  return [
    schedule,
    upcoming ? waiting("checkin", "01:00") : signed,
    upcoming ? waiting("team", "01:00") : team,
    index < 2 ? waiting("board", "04:00") : board,
    index < 3 ? waiting("contest", "07:00") : contest,
    upcoming ? waiting("tasks", "01:00") : tasks,
    prize,
  ];
}

function updateScene({ event, member, sources, notification }, index, casual) {
  const phase = event.phases[index];
  const id = casual ? papers : eventId;
  const asOf = at(times[index]);
  const state = levels[index];
  event.info = details(event, casual);
  event.settings = resolveEventSettings({
    plaza: { enabled: true, posting: "members" },
    album: { enabled: true },
  });
  event.id = member.event_id = id;
  event.current_phase = phase.id;
  event.phase_version = index + 1;
  event.as_of = asOf;
  event.ended = index === 4;
  event.next_phase_at = phase.until ?? null;
  member.joined_at = "2031-09-15T08:00:00.000Z";
  event.announcement = casual ? "两人一组，先聊聊你喜欢的桥。" : alerts[index];
  notification.items[0].title = event.announcement;
  notification.items[1].title = casual ? "彩纸可在入口自取" : "请保留材料袋，离场前归还工具";
  notification.items.forEach((notice, i) => {
    notice.occurred_at = new Date(Date.parse(asOf) - (i + 1) * 600000).toISOString();
    notice.read_at = i ? asOf : null;
  });
  notification.unread_count = 1;
  const modules = progress(index, casual);
  const schedule = timeline(modules[0].activity_id, index, casual);
  sources.activities.home = async () =>
    ActivityHome.parse({ event_id: id, as_of: asOf, ended: event.ended, modules, schedule });
  sources.profiles.home = async () => ({ state });
}

export async function eventFor(index, casual = false) {
  const sample = scene(casual ? "casual" : "hackathon");
  updateScene(sample, index, casual);
  const { event, sources } = sample;
  const home = await read(sources, "", event.id);
  const code = casual ? "BRG678" : invite.code;
  const { info, settings, announcement } = event;
  const visitor = PublicEvent.parse({ ...invite, code, info, settings, announcement });
  const viewer = { role: "member", duties: [], state: "active", event_id: event.id };
  const member = PublicEvent.parse({ ...visitor, viewer });
  return { home, visitor, member, route: "/e/" + code, phase: home.current_phase };
}
