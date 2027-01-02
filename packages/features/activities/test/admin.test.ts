import { describe, expect, it } from "vitest";
import { drawReason } from "../src/modules/lottery/draw";
import type { Checkin, Contest, Lottery, Schedule } from "../src/activity-types";
import { fieldValue, isoValue, timeConfig } from "../src/manage/clock";
import { brief, checkinPlan, deskAccess, sessionPatch, statusOf } from "../src/manage/model";
import { scoreConfig } from "../src/modules/contest/state";

const open = "2031-03-16T01:00:00.000Z";
const close = "2031-03-16T02:00:00.000Z";
const zone = "Asia/Shanghai";
const live = { zone, ended: false, draft: false, now: Date.parse(open) };
const hall = {
  id: "stage",
  title: "设计工具",
  starts_at: open,
  ends_at: close,
  track: "东厅",
  speaker: "余舟",
  description: "",
  location: "一层",
};
const schedule: Schedule = {
  id: "sessions",
  kind: "schedule",
  version: 1,
  title: "平行会场",
  links: {},
  open: true,
  config: { items: [hall] },
  data: { favorites: [] },
};
const checkin: Checkin = {
  id: "gate",
  kind: "checkin",
  version: 5,
  title: "签到",
  links: { sessions: schedule.id },
  open: true,
  config: { item_id: null, opens_at: open },
  data: { checked_in_at: null, expected: 2, present: [] },
};

describe("活动时区与开放时间", () => {
  it("不借用设备时区，保存未改动的秒数", () => {
    expect(fieldValue(open, zone)).toBe("2031-03-16T09:00");
    expect(isoValue("2031-03-16T09:00", zone)).toBe(open);
    expect(isoValue("2031-03-16T06:45", "Asia/Kathmandu")).toBe(open);
    expect(isoValue("", zone)).toBeNull();
    const old = "2031-03-16T01:00:40.000Z";
    expect(isoValue("2031-03-16T09:00", zone, old)).toBe(old);
  });
  it("遇到夏令时不存在或重复的时刻不悄悄改期", () => {
    expect(() => isoValue("2031-03-09T02:30", "America/New_York")).toThrow();
    expect(() => isoValue("2031-11-02T01:15", "America/New_York")).toThrow();
  });
});
describe("开放和截止各自保存", () => {
  it("开关和截止各自生效，切时段不能取代开放时间", () => {
    const item = {
      ...checkin,
      kind: "board" as const,
      config: { opens_at: open, closes_at: close },
      data: { entries: [], by_team: false },
    };
    expect(statusOf(item, { ...live, now: live.now - 1 })).toBe("未到开放时间");
    expect(statusOf(item, live)).toBe("已开放");
    expect(statusOf(item, { ...live, now: Date.parse(close) })).toBe("已截止");
    expect(statusOf({ ...item, open: false }, live)).toBe("已关闭");
    expect(statusOf(item, { ...live, draft: true })).toBe("发布后生效");
    expect(statusOf(item, { ...live, ended: true })).toBe("活动已结束");
  });
  it("完整更新适用字段，保留时间以外的设置，边界可清空", () => {
    expect(timeConfig(checkin, "", "", zone)).toEqual({ item_id: null, opens_at: null });
    const board = {
      ...checkin,
      kind: "board" as const,
      config: { closes_at: null },
      data: { entries: [], by_team: false },
    };
    expect(timeConfig(board, "2031-03-16T09:00", "2031-03-16T10:00", zone)).toEqual({
      opens_at: open,
      closes_at: close,
    });
    expect(() => timeConfig(board, "2031-03-16T09:00", "2031-03-16T09:00", zone)).toThrow(/晚于/);
  });
});

it("各场次统计标出厅与环节，历史记录不计入本次到场", () => {
  const data: Checkin["data"] = {
    ...checkin.data,
    session_label: "东厅 · 设计工具 · 一层",
    present: [
      { user_id: "current", at: open, by: "scan" },
      { user_id: "legacy", at: open, by: "organizer", historical: true },
    ],
  };
  expect(brief({ ...checkin, data })).toBe("东厅 · 设计工具 · 一层 · 1 / 2 人");
});

describe("接入日程与分场签到", () => {
  it("优先复用模板中还未选环节的签到，保留开放时间，不重复添加", () => {
    const preset = checkinPlan([checkin], schedule, hall);
    expect(preset).toMatchObject({ kind: "reuse", activity: checkin });
    const next = sessionPatch(checkin, "sessions:stage");
    expect(next).toEqual({
      config: { item_id: "stage", opens_at: open },
      links: { sessions: "sessions" },
    });
    expect(checkinPlan([{ ...checkin, ...next }], schedule, hall).kind).toBe("existing");
    expect(checkinPlan([{ ...checkin, ...next }], schedule, { ...hall, id: "west" }).kind).toBe(
      "new",
    );
  });
  it("整场与分场独立，清除日程不能删掉原开放时间", () => {
    expect(checkinPlan([{ ...checkin, links: {} }], schedule, hall).kind).toBe("new");
    expect(sessionPatch(checkin, "")).toEqual({
      config: { opens_at: open, item_id: null },
      links: {},
    });
  });
});

describe("比赛和开奖", () => {
  it("赛道与评分设置一次提交，禁止空名、重复赛道和非整数满分", () => {
    const config: Contest["config"] = {
      opens_at: open,
      closes_at: close,
      criteria: [{ id: "craft", name: "完成度", max: 25 }],
      judges: ["one"],
      tracks: [],
      audience_votes: 0,
    };
    expect(scoreConfig(config, "应用、创意", config.criteria, 3)).toEqual({
      ...config,
      tracks: ["应用", "创意"],
      audience_votes: 3,
    });
    expect(() => scoreConfig(config, "应用，应用", config.criteria, 3)).toThrow();
    expect(() => scoreConfig(config, "", [{ id: "one", name: "  ", max: 5 }], 1)).toThrow();
    expect(() => scoreConfig(config, "", [{ id: "one", name: "可用", max: 2.5 }], 1)).toThrow();
  });
});
describe("抽奖人数和状态", () => {
  it("配置未保存、名额用完、无人达标、未开放和活动结束不允许开奖", () => {
    const prize = { id: "tea", name: "茶杯", count: 1 };
    const item: Lottery = {
      ...checkin,
      kind: "lottery",
      config: { opens_at: open, prizes: [prize], min_tasks: 1 },
      data: { winners: [], remaining: 1, eligible: true, eligibility_reasons: [] },
    };
    expect(drawReason(item, prize, live, false)).toBe("");
    expect(drawReason(item, prize, live, true)).toContain("保存");
    expect(drawReason(item, prize, { ...live, ended: true }, false)).toContain("结束");
    expect(drawReason(item, prize, { ...live, now: live.now - 1 }, false)).toContain("开放");
    expect(
      drawReason(
        { ...item, data: { ...item.data, remaining: 0, empty_reason: "尚无人签到" } },
        prize,
        live,
        false,
      ),
    ).toBe("尚无人签到");
    const winner = { user_id: "one", name: "白鸽", prize_id: "tea" };
    expect(
      drawReason({ ...item, data: { ...item.data, winners: [winner] } }, prize, live, false),
    ).toContain("已抽完");
  });
});

describe("工作台只给能执行现场操作的人读取", () => {
  it("切时段不提前给名单，草稿即使是管理者也不显示", () => {
    expect(deskAccess(checkin, { ...live, draft: true }, true)).toBe("blocked");
    expect(deskAccess(checkin, { ...live, now: live.now - 1 }, true)).toBe("blocked");
    expect(deskAccess(checkin, { ...live, now: live.now - 1 }, false)).toBe("blocked");
    expect(deskAccess(checkin, live, false)).toBe("open");
  });
  it("未开放但保留历史记录时只让管理者撤销", () => {
    const data = { ...checkin.data, present: [{ user_id: "one", at: open, by: "scan" as const }] };
    const later = { ...live, now: live.now - 1 };
    expect(deskAccess({ ...checkin, data }, later, true)).toBe("corrections");
    expect(deskAccess({ ...checkin, data }, later, false)).toBe("blocked");
  });
  it("截止和关闭撤回工作人员入口，不影响管理者事后补录", () => {
    const task = {
      ...checkin,
      kind: "tasks" as const,
      config: { tasks: [], closes_at: close },
      data: { done: {} },
    };
    expect(deskAccess(task, { ...live, now: Date.parse(close) }, false)).toBe("blocked");
    expect(deskAccess({ ...checkin, open: false }, live, false)).toBe("blocked");
    expect(deskAccess(checkin, { ...live, ended: true }, false)).toBe("blocked");
    expect(deskAccess(checkin, { ...live, ended: true }, true)).toBe("open");
  });
});

describe("不同板块分别保留适用的日期和原内容", () => {
  it("组队只有截止，打卡修改开放时间不能清空任务", () => {
    const team = {
      ...checkin,
      kind: "team" as const,
      config: { max_size: 3, closes_at: close },
      data: { teams: [], my_team_id: null, applied: [] },
    };
    expect(timeConfig(team, "2031-03-16T09:00", "", zone)).toEqual({
      max_size: 3,
      closes_at: null,
    });
    const tasks = [{ id: "bird", title: "纸鸟", description: "", verify: "organizer" as const }];
    const board = {
      ...checkin,
      kind: "tasks" as const,
      config: { tasks, closes_at: close },
      data: { done: {} },
    };
    expect(timeConfig(board, "2031-03-16T09:00", "2031-03-16T10:00", zone)).toEqual({
      tasks,
      opens_at: open,
      closes_at: close,
    });
  });
  it("旧场不填开放时间沿用板块开关，损坏的日期不提前显示开放", () => {
    const old = { ...checkin, config: { item_id: null } };
    expect(statusOf(old, live)).toBe("已开放");
    expect(statusOf({ ...old, open: false }, live)).toBe("已关闭");
    expect(deskAccess({ ...old, config: { ...old.config, opens_at: "bad" } }, live, false)).toBe(
      "blocked",
    );
  });
});
