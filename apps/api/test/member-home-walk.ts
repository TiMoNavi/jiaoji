/** 六场使用不同编号和真实现场记录。报名、画像、通知与对话状态沿用首页的虚构依赖。 */
import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createActivityApi } from "@jiaoji/activity/public";
import { createActivityService, type ActivitySignups } from "@jiaoji/activity/service";
import { phaseAt } from "@jiaoji/event/phases/clock";
import type { ActivityKind, EventGate, EventTemplateId } from "@jiaoji/schema";
import type { HomeEvent } from "../src/home";
import { read, userId } from "./member-home-samples";
import { historicalScene } from "./member-home-historical";

function clockFor(event: HomeEvent) {
  const boundary = (n: number) => event.phases[n]!.starts_at!;
  const start = boundary(1);
  const end = boundary(4);
  const before = (time: string) => new Date(Date.parse(time) - 60_000).toISOString();
  const clock = () => new Date(event.as_of);
  function move(time: string) {
    const phase = phaseAt(event.phases, new Date(time), null);
    event.as_of = time;
    event.current_phase = phase.id;
    event.phase_gap = phase.gap;
    event.next_phase_at = phase.next?.toISOString() ?? null;
    event.ended = phase.id === "after";
  }
  move(before(start));
  return { start, end, clock, boundary, move, before };
}

function standing(eventId: string, host: string, peer: string): ActivitySignups {
  const members = [host, userId, peer].map((id) => ({
    id,
    role: id === host ? ("organizer" as const) : ("member" as const),
    admission_id: randomUUID(),
  }));
  return {
    async standing({ user_id, event_id }) {
      const role = members.find((person) => person.id === user_id)?.role;
      if (!role || event_id !== eventId) return { standing: null };
      return { standing: { role, participant: role === "member", onsite: role === "organizer" } };
    },
    async roster({ event_id }) {
      return { members: event_id === eventId ? members : [] };
    },
  };
}

function gateFor(event: HomeEvent, end: string): EventGate {
  return {
    id: event.id,
    title: event.info.title,
    invite_code: "PPR345",
    status: "published",
    created_at: event.as_of,
    ends_at: end,
    registration_paused: false,
    join_policy: "open",
    people_visibility: "members",
    join_deadline: null,
    capacity: 100,
  };
}

async function startDay(db: Db, template: EventTemplateId) {
  const { event, member, sources } = historicalScene(template);
  const event_id = randomUUID();
  event.id = member.event_id = event_id;
  const times = clockFor(event);
  const host = randomUUID();
  const peer = randomUUID();
  const signups = standing(event.id, host, peer);
  const gate = gateFor(event, times.end);
  member.joined_at = gate.created_at;
  const events = { gates: async () => ({ events: [gate] }) };
  // 普通主页没有画像候选依赖。只有找人进程能带当次入场的发布证明。
  const service = createActivityService(db, times.clock, async () => new Map(), signups, events);
  const api = createActivityApi(db, signups, service.report, events, times.clock);
  sources.activities = api;
  const input = { event_id, user_id: host, template_id: template };
  const initial = await api.applyPreset(input);
  const ids = new Map(initial.activities.map((item) => [item.kind, item.id]));
  const configure = (kind: ActivityKind, config: unknown) =>
    service.update(host, event.id, ids.get(kind)!, { version: 0, config });
  const act = (actor: string, kind: ActivityKind, action: string, input: unknown) =>
    service.act(actor, event.id, ids.get(kind)!, { action, input, request_id: randomUUID() });
  const status = () => api.presetStatus(input);
  return { ...times, host, peer, service, event, sources, template, ids, configure, act, status };
}

type Day = Awaited<ReturnType<typeof startDay>>;

async function arrival(day: Day) {
  const { start, end, ids, configure, template } = day;
  const item = {
    id: randomUUID(),
    starts_at: start,
    ends_at: end,
    title: "纸桥工坊",
    track: "甲厅",
    location: "一楼",
    speaker: "林禾",
    description: "动手制作",
  };
  if (ids.has("schedule")) await configure("schedule", { items: [item] });
  if (ids.has("checkin")) {
    await configure("checkin", {
      item_id: template === "academic" ? item.id : null,
      opens_at: start,
    });
  }
}

async function hackathon(day: Day) {
  const { host, configure, boundary } = day;
  await configure("board", { opens_at: boundary(2), closes_at: boundary(3) });
  await configure("contest", {
    opens_at: boundary(3),
    closes_at: boundary(4),
    judges: [host],
    tracks: [],
    criteria: [{ id: randomUUID(), name: "制作", max: 10 }],
    audience_votes: 1,
  });
}

// 老休闲局保留原有的两块内容，新建休闲局不再自动带上它们。
async function addChallenges({ service, host, event, ids }: Day) {
  const tasks = await service.create(host, event.id, { kind: "tasks" });
  const draw = await service.create(host, event.id, {
    kind: "lottery",
    links: { attendees: ids.get("checkin")!, completions: tasks.id },
  });
  ids.set("tasks", tasks.id);
  ids.set("lottery", draw.id);
}

async function challenges(day: Day) {
  const { configure, template, boundary, before, end } = day;
  const competition = template === "hackathon";
  const tasks = Array.from({ length: competition ? 6 : 1 }, (_, n) => ({
    id: randomUUID(),
    verify: "self",
    title: "折纸练习" + (n + 1),
    description: "折一张纸",
  }));
  const prize = { id: randomUUID(), name: "小画册", count: 1 };
  await configure("tasks", { opens_at: boundary(competition ? 1 : 2), closes_at: end, tasks });
  const opens_at = competition ? before(end) : boundary(3);
  await configure("lottery", { opens_at, min_tasks: 1, prizes: [prize] });
  const complete = async (from: number, until: number) => {
    for (const task of tasks.slice(from, until)) {
      await day.act(userId, "tasks", "complete", { task_id: task.id });
    }
  };
  const draw = () => day.act(day.host, "lottery", "draw", { prize_id: prize.id });
  return { complete, draw };
}

async function submit(day: Day) {
  const { act, peer } = day;
  for (const actor of [userId, peer]) {
    const title = actor === userId ? "纸船" : "纸桥";
    await act(actor, "board", "submit", { title, summary: "共同折纸", url: "" });
  }
}

async function finishContest(day: Day) {
  const { service, event, act, host } = day;
  const board = (await service.list(userId, event.id)).items.find((item) => item.kind === "board");
  if (!board || board.kind !== "board") throw Error("缺少作品板块");
  const other = board.data.entries.find((item) => !item.mine);
  if (!other) throw Error("缺少其他队伍作品");
  await act(userId, "contest", "vote", { entry_id: other.id, on: true });
  await act(host, "contest", "publish", {});
}

async function beforeReading(
  day: Day,
  phase: number,
  stamps?: Awaited<ReturnType<typeof challenges>>,
) {
  const { boundary, move, template, act, host, peer } = day;
  if (phase) move(boundary(phase));
  const immediate = template === "hackathon" || template === "forum";
  if (day.ids.has("checkin") && phase === (immediate ? 1 : 2)) {
    await act(host, "checkin", "mark", { user_id: userId, present: true });
  }
  if (template === "casual" && phase === 3) await stamps!.complete(0, 1);
  if (template !== "hackathon") return;
  if (phase === 1) await stamps!.complete(0, 2);
  if (phase === 2) {
    await act(userId, "team", "create", { name: "云帆", recruiting: "纸艺", gaps: ["设计"] });
    await act(peer, "team", "create", { name: "溪桥", recruiting: "模型" });
    await stamps!.complete(2, 4);
  }
  if (phase === 3) await stamps!.complete(4, 5);
}

export async function eventWalk(db: Db, template: EventTemplateId) {
  const day = await startDay(db, template);
  await arrival(day);
  if (template === "hackathon") await hackathon(day);
  if (template === "hackathon" || template === "casual") await addChallenges(day);
  const stamps = day.ids.has("tasks") ? await challenges(day) : undefined;
  const { event, sources } = day;
  const visit = async (state: "empty" | "published") => {
    sources.profiles.home = async () => ({ state });
    return read(sources, "", event.id);
  };
  async function leavePhase(phase: number) {
    if (template === "hackathon" && phase === 2) await submit(day);
    if (phase !== 3 || !stamps) return;
    day.move(day.before(day.end));
    if (template === "hackathon") {
      await finishContest(day);
      await stamps.complete(5, 6);
    }
    await stamps.draw();
  }
  return {
    event,
    visit,
    leavePhase,
    status: day.status,
    enterPhase: (phase: number) => beforeReading(day, phase, stamps),
  };
}
