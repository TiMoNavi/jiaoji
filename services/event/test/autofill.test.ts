import { expect, it, vi } from "vitest";
import { creationGroups, joinOptions } from "@jiaoji/schema";
import { createModelDrafter } from "../src/draft";
import { eventFill } from "../src/autofill";

function sample(title: string) {
  const messages: string[] = [];
  const onUsage = vi.fn();
  const write = createModelDrafter({
    baseUrl: "https://draft.invalid",
    model: "sample",
    key: "",
    onUsage,
    async request(_url, options) {
      messages.push(String(options?.body));
      const content = JSON.stringify({
        title,
        description: "欢迎大家参加",
        kind: "custom",
        location: "擅自加的场地",
        starts_at: "2032-08-18T13:00:00Z",
        capacity: "99",
        join_policy: "approval",
        fill: { location: "擅自加的场地" },
      });
      return Response.json({ choices: [{ message: { content } }] });
    },
  });
  return { write, onUsage, messages };
}

it("保留旧的文案建议，三屏建场只取本人明确说过的名称和人数，周六下午不补日期", async () => {
  const { write, onUsage } = sample("桌游局");
  const draft = await write("周六下午桌游局，20 人");
  expect(draft.description).toBe("欢迎大家参加");
  expect(draft.fill).toEqual({ title: "桌游局", capacity: 20 });
  expect(onUsage).toHaveBeenCalledTimes(1);
  expect((await sample("模型另起的名字").write("想办一场桌游局")).fill).toEqual({});
});

it("完整日期和时间段不被当作号码，联系方式不送给模型，地点名称不靠模型改写", async () => {
  const { write, messages } = sample("改出的名字");
  const idea = "名称：折纸夜，2028-03-15 19:00-21:00，地点：东厅，限 30 人，联系我 13800000000";
  expect((await write(idea)).fill).toEqual({
    title: "折纸夜",
    starts_at: "2028-03-15T19:00:00+08:00",
    ends_at: "2028-03-15T21:00:00+08:00",
    location: "东厅",
    capacity: 30,
  });
  expect(messages[0]).toContain("2028年03月15日");
  expect(messages[0]).not.toContain("13800000000");
});

it("明确指定地点时原样采用地名，跨行号码或私密内容不送模型", async () => {
  const { write, messages } = sample("折纸夜");
  const idea = "想办一场折纸夜，地点在江边书店，最多20人，电话 138\n00000000";
  expect((await write(idea)).fill).toEqual({ title: "折纸夜", location: "江边书店", capacity: 20 });
  expect(messages[0]).not.toMatch(/138|00000000|电话/u);
  await expect(write("折纸夜，密码仅供本人使用")).rejects.toMatchObject({
    code: "upstream_failed",
  });
  expect(messages).toHaveLength(1);
});

it("同一行的完整字段相互独立，明确写了的简介照录", async () => {
  const { write } = sample("模型改的标题");
  const idea =
    "活动名：折纸夜，时间：2028年3月15日19点至21点，地点在江边书店，人数上限：30，活动简介：自带彩纸";
  expect((await write(idea)).fill).toEqual({
    title: "折纸夜",
    description: "自带彩纸",
    location: "江边书店",
    capacity: 30,
    starts_at: "2028-03-15T19:00:00+08:00",
    ends_at: "2028-03-15T21:00:00+08:00",
  });
});

it("地点变为待定、只提日期或只选报名方式时，不把别的空填成名称", () => {
  expect(eventFill("地点：东厅，地点待定", "东厅")).toEqual({});
  expect(eventFill("周六下午", "周六下午")).toEqual({});
  expect(eventFill("我来审核", "我来审核")).toEqual({ join_policy: "approval" });
  expect(eventFill("20人", "20人")).toEqual({ capacity: 20 });
  expect(eventFill("人数：20，待定。名称：2028秋游", "2028秋游")).toEqual({ title: "2028秋游" });
  expect(eventFill("地点：东厅，或西厅，20人", "")).toEqual({ capacity: 20 });
  expect(eventFill("2028年3月15日晚上12点", "")).toEqual({});
  expect(eventFill("2028年3月15日下午2点至05:00", "")).toEqual({});
  expect(eventFill("2028年3月15日", "2028年3月15日")).toEqual({});
  expect(eventFill("地点在东厅", "地点在东厅")).toEqual({ location: "东厅" });
  for (const when of ["周六下午", "下周六", "周六下午2点", "下午", "2028年3月15日", "明天", "假期"])
    expect(eventFill("想在" + when + "办一场折纸夜", "折纸夜")).toEqual({ title: "折纸夜" });
  expect(eventFill("20人。先别用。", "")).toEqual({});
  expect(eventFill("名称：折纸夜。名称待定。", "折纸夜")).toEqual({});
  expect(eventFill("折纸夜，地点：demo\n@example.com，20人", "折纸夜")).toEqual({
    title: "折纸夜",
    capacity: 20,
  });
  expect(eventFill("折纸夜，地点：138\n00000000，20人", "折纸夜")).toEqual({
    title: "折纸夜",
    capacity: 20,
  });
});

it("活动简介保留逗号后的条件和分句，不把后面的地点串进简介", () => {
  for (const description of ["欢迎参加，只限报名者", "带一张彩纸来，和大家一起折一盏星星灯。"]) {
    expect(eventFill("活动简介：" + description, "")).toEqual({ description });
  }
  expect(eventFill("简介：喜欢纸艺，地点：西厅", "")).toEqual({ location: "西厅" });
});

it.each([
  ["2028年3月15日下午2点半到4点", "14:30", "16:00"],
  ["2028/3/15 09:10 至 10:00", "09:10", "10:00"],
  ["开始时间：2028年3月15日9时，结束时间：2028年3月15日10时15分", "09:00", "10:15"],
  ["时间：2028年3月15日 17：30～19：00", "17:30", "19:00"],
])("北京时区的明确日期时段 %s", (source, start, end) => {
  expect(eventFill(source, "")).toEqual({
    starts_at: "2028-03-15T" + start + ":00+08:00",
    ends_at: "2028-03-15T" + end + ":00+08:00",
  });
});

it("只填给出的开始时刻，跨日需要明确说明两天", () => {
  const start = "2028年3月15日晚上8点";
  const starts_at = "2028-03-15T20:00:00+08:00";
  expect(eventFill(start, "")).toEqual({ starts_at });
  expect(eventFill(start + "至2028-03-16 02:00", "")).toEqual({
    starts_at,
    ends_at: "2028-03-16T02:00:00+08:00",
  });
});

it.each([
  "地点：西厅或东厅",
  "地点：西厅，地点：东厅",
  "地点：待定",
  "地点：不是西厅",
  "活动名：折纸夜，活动名：纸桥夜",
  "不办折纸夜",
  "名称：折纸夜，先别用",
  "不限制20人",
  "20人或30人",
  "限20人，改为30人",
  "已报名20人",
  "5001人",
  "0人",
  "如果有时间，2028年3月15日下午2点",
  "时间：下周六",
  "3月15日下午2点",
  "2028年3月15日",
  "2027-02-29 14:00",
  "2028-03-15 24:00",
  "2028-03-15 18:00-10:00",
  "2028-03-15 12:00，时间待定",
  "2028-03-15 09:00，2028-03-16 10:00",
  "2028年3月15日下午2点？",
])("含糊、否定、冲突和越界的字段留空，原话为 %s", (source) => {
  expect(eventFill(source, "折纸夜")).toEqual({});
});

it("按模板说明和报名选项的原文填写，选项冲突时不猜", () => {
  for (const { card, templates } of creationGroups()) {
    const value = "活动类型：" + card.label + "，" + joinOptions.approval.label;
    expect(eventFill(value, "")).toEqual({
      template_id: templates[0]!.id,
      join_policy: "approval",
    });
  }
  expect(eventFill("我来审核，谁都能来", "")).toEqual({});
});
