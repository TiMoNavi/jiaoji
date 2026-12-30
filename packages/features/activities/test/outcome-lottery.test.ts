import { createElement } from "react";
import { expect, it } from "vitest";
import { LotteryBlock } from "../src/modules/lottery/member";
import { LotterySettings } from "../src/modules/lottery/settings";
import { prizesFor } from "../src/modules/lottery/display";
import type { Lottery, Checkin } from "../src/activity-types";
import { member, render, base, at } from "./outcome-samples";

const prize = { id: "mug", name: "手绘杯", count: 4 };
const gift = { id: "map", name: "地图册", count: 2 };
const winner = { user_id: "one", prize_id: prize.id, name: "桑榆" };
const draw: Lottery = {
  ...base,
  kind: "lottery",
  title: "夜场抽奖",
  links: { attendees: "linked" },
  config: { prizes: [prize, gift], min_tasks: 1 },
  data: { eligible: true, eligibility_reasons: [], winners: [winner] },
};
const linked: Checkin = {
  ...base,
  kind: "checkin",
  id: "linked",
  config: { item_id: null },
  data: { checked_in_at: at },
};
const show = (activity = draw) =>
  render(createElement(LotteryBlock, { ...member, activity, items: [linked] }));

it("已公布一项只统计当前有效获奖人，未抽奖品和原资格入口保留", () => {
  const html = show();
  expect(html).toContain("幸运开奖");
  expect(html).toContain("1 人中奖");
  expect(html).not.toContain("6 人中奖");
  for (const label of [
    "夜场抽奖",
    "手绘杯",
    "桑榆",
    "地图册",
    "暂无中奖记录",
    "已签到 · 查看记录",
    "具备资格",
    "/e/" + member.code,
  ])
    expect(html).toContain(label);
  expect(html).not.toMatch(/作废|管理开奖|>one<|user_id/);
});

it("两人同名仍各占一个名额，不按昵称推断状态。撤销和切换实例时不留旧名单", () => {
  const active = {
    ...draw,
    data: { ...draw.data, winners: [winner, { ...winner, user_id: "two", name: winner.name }] },
  };
  expect(show(active)).toContain("2 人中奖");
  expect(
    prizesFor({
      ...draw,
      data: { ...draw.data, winners: [winner, { ...winner, prize_id: "gone" }] },
    }).people,
  ).toBe(1);
  const none = {
    ...draw,
    data: { eligible: false, eligibility_reasons: ["你的奖项已作废"], winners: [] },
  };
  expect(show(none)).toContain("你的奖项已作废");
  for (const page of [
    none,
    { ...active, open: false },
    { ...active, config: { ...active.config, opens_at: "2099-01-01T00:00:00Z" } },
  ])
    expect(show(page)).not.toMatch(/幸运开奖|桑榆/);
});

it("管理页保留已离场记录及作废和补抽权限，不将占用名额当做有效人数", () => {
  const activity = {
    ...draw,
    data: {
      ...draw.data,
      remaining: 1,
      winners: [winner, { ...winner, user_id: "old", name: "已离场" }],
    },
  };
  const html = render(
    createElement(LotterySettings, {
      activity,
      eventId: member.eventId,
      checkins: [linked],
      taskLists: [],
      run: async () => true,
      busy: false,
      clock: { now: Date.parse(at), zone: member.timeZone, draft: false, ended: false },
      onSave: async () => true,
    }),
  );
  for (const label of ["2 条中奖记录", "已离场", "作废", "补抽", "还能抽 1 人"])
    expect(html).toContain(label);
  expect(html).not.toContain("2 人中奖");
  expect(render(createElement(LotteryBlock, { ...member, activity, organizer: true }))).toContain(
    "管理开奖",
  );
});
