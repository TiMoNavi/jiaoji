import { randomUUID } from "node:crypto";
import type { ActivityKind } from "@jiaoji/schema";
import { presetRows } from "../../src/presets/definitions";
import { MODULES } from "../../src/registry";
import type { Row } from "../../src/service/types";
import { session } from "./preset-samples";

export const previousDate = "2029-02-12T04:00:00Z";
export const previousMember = randomUUID();
export const privateAnswer = "旧场填写的私密答案";

export function find(rows: Row[], kind: ActivityKind) {
  const result = rows.find((row) => row.kind === kind);
  if (!result) throw new Error("样例缺少" + kind);
  return result;
}

function meeting(eventId: string, name: string) {
  const rows = presetRows(eventId, "academic");
  const schedule = find(rows, "schedule");
  const checkin = find(rows, "checkin");
  const item = {
    ...session("旧场分享"),
    starts_at: previousDate,
    speaker: "虚构讲者",
    location: "旧场地",
    track: "旧会场",
    description: privateAnswer,
  };
  schedule.title = name + "日程";
  schedule.config = { items: [item] };
  schedule.state = {
    favorites: { [previousMember]: [item.id] },
    handouts: { [item.id]: randomUUID() },
  };
  checkin.title = name + "签到";
  checkin.config = { item_id: item.id };
  return { schedule, checkin };
}

function competition(eventId: string) {
  const rows = presetRows(eventId, "hackathon");
  const team = find(rows, "team");
  const board = find(rows, "board");
  const contest = find(rows, "contest");
  team.config = { max_size: 8, closes_at: previousDate };
  board.config = { closes_at: previousDate };
  contest.config = {
    judges: [previousMember],
    tracks: ["创新", "实用"],
    criteria: [{ id: randomUUID(), name: "可操作性", max: 8 }],
    audience_votes: 2,
    closes_at: previousDate,
  };
  contest.state = {
    scores: { [previousMember]: {} },
    votes: { [previousMember]: [] },
    judgeAdmissions: { [previousMember]: randomUUID() },
    published: { at: previousDate, results: [] },
  };
  return [team, board, contest];
}

// 旧休闲局有打卡和抽奖，不能用新建活动的默认板块推断旧场配置。
function previousBlock(eventId: string, kind: ActivityKind): Row {
  const module = MODULES[kind];
  return {
    id: randomUUID(),
    eventId,
    kind,
    kindVersion: module.version,
    title: module.title,
    config: module.defaultConfig(),
    state: module.initialState(),
    links: {},
    open: true,
    version: 0,
    createdAt: new Date(previousDate),
    updatedAt: new Date(previousDate),
  };
}

function picnic(eventId: string) {
  const checkin = previousBlock(eventId, "checkin");
  const tasks = previousBlock(eventId, "tasks");
  const lottery = previousBlock(eventId, "lottery");
  lottery.links = { attendees: checkin.id, completions: tasks.id };
  tasks.config = {
    tasks: [
      { id: randomUUID(), title: "集章", description: privateAnswer, verify: "code" },
      {
        id: randomUUID(),
        title: "做纸桥",
        description: "https://example.invalid/form",
        verify: "organizer",
      },
    ],
    closes_at: previousDate,
  };
  lottery.config = {
    prizes: [{ id: randomUUID(), name: "蓝色纸船", count: 3 }],
    min_tasks: 2,
  };
  lottery.open = false;
  lottery.state = { winners: [{ user_id: previousMember }], excluded: [previousMember] };
  return [checkin, tasks, lottery];
}

export function previousActivities(eventId: string): Row[] {
  const east = meeting(eventId, "基础");
  const west = meeting(eventId, "进阶");
  // 后定义的日程也能被前面的签到引用，同类板块不能按种类猜连接。
  return [
    east.checkin,
    west.schedule,
    west.checkin,
    east.schedule,
    ...competition(eventId),
    ...picnic(eventId),
  ].map((row, index) => ({
    ...row,
    createdAt: new Date(Date.parse(previousDate) + index),
    version: 5,
    config: {
      ...(row.config as object),
      ...(["board", "contest", "tasks", "lottery", "checkin"].includes(row.kind)
        ? { opens_at: "2029-02-12T03:00:00Z" }
        : {}),
      private_input: privateAnswer,
      uploaded_file: randomUUID(),
    },
    state: { ...(row.state as object), old_data: privateAnswer },
  }));
}
