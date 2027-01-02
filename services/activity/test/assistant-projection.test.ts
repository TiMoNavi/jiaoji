import { expect, it } from "vitest";
import { activityGames, activityPerson, type ActivityView } from "@jiaoji/schema";
import { assistantData } from "../src/assistant-data";

const view: Extract<ActivityView, { kind: "lottery" }> = {
  kind: "lottery",
  open: true,
  links: {},
  version: 1,
  title: "集章纪念",
  id: "a",
  config: { prizes: [{ id: "red", name: "彩铅", count: 1 }], min_tasks: 1 },
  data: {
    winners: [{ user_id: "mine", name: "阿沐", prize_id: "red" }],
    eligible: true,
    eligibility_reasons: [],
    remaining: 8,
  },
};
const now = new Date("2031-06-08T12:00:00Z");
it("个人和集体工具只返回各自声明的内容，管理者人数和内部编号不外传", () => {
  const games = assistantData([view], activityGames.name, now);
  expect(Object.fromEntries(games)).toEqual({
    lotteries: [
      { name: "集章纪念", eligible: true, prizes: [{ name: "彩铅", count: 1, winners: ["阿沐"] }] },
    ],
  });
  expect(assistantData([view], activityPerson.name, now, "mine").get("prizes")).toEqual(["彩铅"]);
  expect(assistantData([view], activityPerson.name, now, "other").get("prizes")).toEqual([]);
  expect(assistantData([view], "activity.undeclared", now).size).toBe(0);
});
it("关闭和未到开放时间的场次不参与工具返回", () => {
  const future = { ...view, config: { ...view.config, opens_at: "2031-06-08T13:00:00Z" } };
  const items = [{ ...view, open: false }, future];
  expect(assistantData(items, activityGames.name, now).size).toBe(0);
  expect(assistantData(items, activityPerson.name, now, "mine").size).toBe(0);
});
