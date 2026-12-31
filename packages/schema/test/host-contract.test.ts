import { expect, test } from "vitest";
import {
  EMPTY_EVENT_INFO,
  missingForPublish,
  waitlistEnabled,
  EventEdit,
  initialBoards,
  type StartingTemplate,
  ActivityPresetInput,
  DOMAIN_EVENTS,
  RosterApplication,
  EventStatus,
  MemberState,
  CancelEvent,
  creationGroups,
  startingTemplates,
  joinOptions,
  EventAutofill,
} from "../src";

test("显式选择时间、地点待定即可发布，介绍可以不填", () => {
  const pending = EventEdit.parse({ title: "星灯工坊", time_pending: true, location: "地点待定" });
  expect(missingForPublish({ ...EMPTY_EVENT_INFO, ...pending })).toEqual([]);
  expect(missingForPublish(EMPTY_EVENT_INFO)).toEqual(["名称", "开始时间", "结束时间", "地点"]);
  expect(EventAutofill.parse({ title: "星灯工坊" })).toEqual({ title: "星灯工坊" });
});
test("有上限时默认候补，主办方可以关闭", () => {
  expect(waitlistEnabled({ capacity: 1 })).toBe(true);
  expect(waitlistEnabled({ capacity: null, waitlist_enabled: true })).toBe(false);
  expect(waitlistEnabled({ capacity: 1, waitlist_enabled: false })).toBe(false);
  expect(MemberState.parse("waitlisted")).toBe("waitlisted");
});
test("取消活动必须单独确认", () => {
  expect(EventStatus.parse("cancelled")).toBe("cancelled");
  expect(CancelEvent.safeParse({ reason: "下雨" }).success).toBe(false);
  expect(CancelEvent.parse({ confirm: true })).toEqual({ confirm: true });
});
test("每份模板都能从一张类型卡进入，参加者按钮与谁能来一一对应", () => {
  expect(
    creationGroups()
      .flatMap((group) => group.templates.map((t) => t.id))
      .sort(),
  ).toEqual(startingTemplates.map((t) => t.id).sort());
  expect(Object.values(joinOptions).map((option) => option.button)).toEqual([
    "报名",
    "申请参加",
    "核对名单并报名",
  ]);
});

test("不能把时间待定和具体时间一起发布", () => {
  expect(
    missingForPublish({
      ...EMPTY_EVENT_INFO,
      title: "创作之夜",
      location: "小屋",
      time_pending: true,
      untimed: true,
    }),
  ).toEqual(["时间设置"]);
});

test("保留原申请区分已核对待补题，兼容未标记的旧申请", () => {
  const application = {
    id: "9846ce95-5cf3-4e9d-9661-5019abed9a93",
    claimant: "黎穗",
    submitted_at: "2026-12-30T10:00:00Z",
    reference: "0ABF-713C-502E",
  };
  expect(RosterApplication.parse(application)).toEqual(application);
  const cleared = { ...application, verified_pending_form: true };
  expect(RosterApplication.parse(cleared)).toEqual(cleared);
});

test("名单申请变动只允许携带活动编号", () => {
  const change = DOMAIN_EVENTS["event.roster.changed"];
  const item = { event_id: "f8020b3f-c353-43bc-952a-0deb1e287f9e" };
  expect(change.parse(item)).toEqual(item);
  for (const extra of [{ student: "虚构学号" }, { applicant: "虚构学员" }, { approved: true }])
    expect(change.safeParse({ ...item, ...extra }).success).toBe(false);
});

test("举报变更只触发重读，不接受正文", () => {
  const change = DOMAIN_EVENTS["event.reports.changed"];
  const item = { event_id: "f8020b3f-c353-43bc-952a-0deb1e287f9e" };
  expect(change.parse(item)).toEqual(item);
  expect(change.safeParse({ ...item, reason: "某条举报" }).success).toBe(false);
  expect(EventEdit.parse({ announcement: "集合", announcement_public: false })).toEqual({
    announcement: "集合",
    announcement_public: false,
  });
});

test("按声明切换参赛连接，缺省保留旧连接且互不改写", () => {
  const template: Pick<StartingTemplate, "initial"> = {
    initial: [
      { kind: "team", by_entry: { individual: { omit: true } } },
      {
        kind: "board",
        links: { teams: "team" },
        by_entry: { individual: { links: {} }, either: { config: { allow_solo: true } } },
      },
    ],
  };
  expect(ActivityPresetInput.shape.competition_entry.safeParse("unknown").success).toBe(false);
  expect(initialBoards(template, "individual")).toEqual([
    { kind: "board", links: {}, config: undefined },
  ]);
  expect(initialBoards(template, "either")[1]).toEqual({
    kind: "board",
    links: { teams: "team" },
    config: { allow_solo: true },
  });
  expect(initialBoards(template, "team")).toEqual(initialBoards(template));
  expect(initialBoards(template)[1]?.links).toEqual({ teams: "team" });
  expect(initialBoards(template)[1]?.config).toBeUndefined();
});
