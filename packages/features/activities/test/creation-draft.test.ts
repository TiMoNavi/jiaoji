import { expect, it } from "vitest";
import type { EntryView } from "@jiaoji/schema";
import { ownContribution, contributionInput } from "../src/modules/board/contributions";

const entry: EntryView = {
  title: "纸桥",
  summary: "打样",
  id: "sample",
  url: "",
  by: "河岸",
  team_id: "paper",
  gaps: [],
  updated_at: "2030-09-20T09:00:00Z",
  mine: true,
  members: [
    { user_id: "first", display_name: "甲" },
    { user_id: "second", display_name: "乙" },
  ],
  contributions: [{ user_id: "first", description: "画草图" }],
};

it("即使能改队伍作品，也不能从编辑权推定本人分工", () => {
  expect(ownContribution(entry, "other")).toBeNull();
  expect(ownContribution(entry, "second")).toBe("");
  expect(ownContribution(entry, "first")).toBe("画草图");
  expect(contributionInput(entry, "other", "搭桥")).toBeUndefined();
  expect(contributionInput(entry, "first", "已".repeat(121))).toBeUndefined();
});

it("分工只传当前确认人的账号核对号，撤回不会带上队友记录", () => {
  expect(contributionInput(entry, "second", " 搭桥 ")).toEqual({
    expected_user_id: "second",
    entry_id: "sample",
    description: "搭桥",
  });
  expect(contributionInput(entry, "first", "")).toEqual({
    expected_user_id: "first",
    entry_id: "sample",
    description: "",
  });
});
