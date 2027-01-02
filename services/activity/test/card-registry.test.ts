import { expect, it } from "vitest";
import { MODULES } from "../src/registry";

it("只有组队、项目、日程、打卡提供发现卡，签到和抽奖不出名单，比赛只为项目补名次", () => {
  const sources = Object.values(MODULES)
    .filter((module) => module.cards)
    .map((module) => module.kind);
  expect(sources.sort()).toEqual(["board", "schedule", "tasks", "team"]);
});
