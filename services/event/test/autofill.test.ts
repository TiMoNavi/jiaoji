import { expect, it } from "vitest";
import { creationGroups } from "@jiaoji/schema";
import { eventFill, intakePrompt, modelIdea } from "../src/autofill";

// 2027-01-01 是周五。口语听不听得懂由模型负责，见 tools/eval-voice/forms.ts。这里只测日历、格式和范围。
const now = new Date("2027-01-01T09:00:00+08:00");

it("日历直接写明本周、下周是哪一天，按北京时间算", () => {
  const { today, calendar, types, who } = intakePrompt("周六下午桌游局", now);
  expect(today).toBe("2027-01-01 本周五");
  expect(calendar).toHaveLength(35);
  expect(calendar).toEqual(
    expect.arrayContaining([
      "2027-01-02 本周六",
      "2027-01-03 本周日",
      "2027-01-04 下周一",
      "2027-01-10 下周日",
      "2027-01-15 下下周五",
      "2027-01-18 周一",
    ]),
  );
  const late = intakePrompt("", new Date("2027-01-03T23:30:00+08:00"));
  expect(late.today).toBe("2027-01-03 本周日");
  expect(late.calendar[1]).toBe("2027-01-04 下周一");
  expect(types.map(({ id }) => id).sort()).toEqual(
    creationGroups()
      .flatMap((group) => group.templates.map(({ id }) => id))
      .sort(),
  );
  expect(who.map(({ id }) => id)).toEqual(["open", "approval", "roster"]);
});

it("说了时段就填好起止，按大概填的项带上标记", () => {
  expect(
    eventFill(
      {
        title: " 桌游局 ",
        date: "2027-01-02",
        from: "14:00",
        until: "17:00",
        place: "星湾书店",
        capacity: "20",
        type: "casual",
        who: "open",
        rough: ["time", "capacity", "title"],
      },
      now,
    ),
  ).toEqual({
    title: "桌游局",
    day: "2027-01-02",
    starts_at: "2027-01-02T14:00:00+08:00",
    ends_at: "2027-01-02T17:00:00+08:00",
    location: "星湾书店",
    capacity: 20,
    template_id: "casual",
    join_policy: "open",
    rough: ["time", "capacity"],
  });
});

it("只知道哪天就只填日期，跨天能算到第二天", () => {
  expect(eventFill({ date: "2027-01-10", rough: ["time"] }, now)).toEqual({ day: "2027-01-10" });
  expect(
    eventFill({ date: "2027-01-02", from: "22:00", until: "01:00", until_date: "2027-01-03" }, now),
  ).toMatchObject({ ends_at: "2027-01-03T01:00:00+08:00" });
});

it.each([
  ["过去的日期", { date: "2026-12-31", from: "14:00" }],
  ["不存在的日期", { date: "2027-02-30" }],
  ["太远的日期", { date: "2035-01-01" }],
  ["不是日期", { date: "周六", from: "下午" }],
  ["不存在的类型", { type: "party" }],
  ["不存在的选项", { who: "friends" }],
  ["不合理的人数", { capacity: -3 }],
  ["不是数字的人数", { capacity: "二十" }],
  ["名称里有联系方式", { title: "加微信 wx:demo-33" }],
  ["地点里有网址", { place: "https://example.invalid/room" }],
  ["不是对象", ["桌游局"]],
  ["空回复", null],
])("不合格的项丢掉 %s", (_name, reply) => {
  expect(eventFill(reply, now)).toEqual({});
});

it("一项不合格不连累其他项，结束早于开始时只留开始", () => {
  expect(
    eventFill(
      { title: "桌游局", date: "2027-01-02", from: "14:00", until: "13:00", capacity: 99999 },
      now,
    ),
  ).toEqual({ title: "桌游局", day: "2027-01-02", starts_at: "2027-01-02T14:00:00+08:00" });
});

it("口语原样交给模型，只去掉联系方式", () => {
  const idea = "这周末想约十来个人去爬山，不在学校集合";
  expect(modelIdea(idea)).toBe(idea);
  expect(modelIdea("周六狼人杀，电话 13800000000")).not.toContain("13800000000");
  expect(() => modelIdea("。".repeat(10))).toThrow();
});
