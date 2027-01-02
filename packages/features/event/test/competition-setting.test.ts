import { expect, it } from "vitest";
import type { ActivityPresetStatus } from "@jiaoji/schema";
import { competitionLink, fieldLabels, fieldOf } from "../src/manage/field-model";
import { destination } from "../src/manage/navigation";

it("创建时的参赛方式只读，旧链接回到设置，不再打开一个无效的编辑器", () => {
  expect(fieldLabels).not.toHaveProperty("competition_entry");
  const location = destination("#event-change-competition_entry");
  expect(location.tab).toBe("settings");
  expect(fieldOf(location.anchor)).toBeUndefined();
});

it("当前提交规则直达唯一的作品来源，有多个或未配置时去现场选择", () => {
  const board = { kind: "board" as const, id: "wall", open: false, title: "作品", links: {} };
  const setup: ActivityPresetStatus = {
    created: false,
    activities: [{ ...board, kind: "contest", id: "score" }],
    issues: [],
  };
  expect(competitionLink()).toBe("#event-activities");
  expect(competitionLink(setup)).toBe("#event-activities");
  setup.activities.push(board);
  expect(competitionLink(setup)).toBe("#event-activity-wall");
  expect(destination(competitionLink(setup)).tab).toBe("live");
  setup.activities.push({ ...board, id: "second" });
  expect(competitionLink(setup)).toBe("#event-activities");
});
