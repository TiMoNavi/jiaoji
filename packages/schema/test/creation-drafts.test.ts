import { describe, expect, it } from "vitest";
import { CreationDraft, CreationDraftInput, CreationSource, draftsFor, findDraft } from "../src";

describe("一次起草只在自己的表单生成候选", () => {
  it("不允许提交外来画像、对话、操作及原话证据", () => {
    const base = { id: "team", idea: "找伙伴一起做染色工具" };
    expect(CreationDraftInput.parse(base)).toEqual(base);
    for (const extra of [
      { actor: "甲" },
      { roster: [] },
      { messages: [] },
      { quote: base.idea },
      { tools: [] },
      { linked_team: "文字" },
      { use_own_profile: "yes" },
      { event_id: "00000000-0000-4000-8000-000000000001" },
    ])
      expect(CreationDraftInput.safeParse({ ...base, ...extra }).success).toBe(false);
    expect(
      CreationSource.safeParse({ revision: "7", event_brief: "简介", linked_team: "招募" }).success,
    ).toBe(false);
  });
  it("本人原话逐字相同，字段不得重复，未安装目录无入口", () => {
    const f = { key: "progress", value: "纸上原型", quote: "纸上原型", origin: "said" };
    const draft = { id: "project", fields: [f] };
    expect(CreationDraft.parse(draft)).toEqual(draft);
    for (const fields of [[f, f], [{ ...f, value: "已经上线" }], [{ ...f, quote: undefined }]]) {
      expect(CreationDraft.safeParse({ ...draft, fields }).success).toBe(false);
    }
    expect(findDraft("constructor")).toBeUndefined();
    expect(draftsFor("team")).toContainEqual(findDraft("team"));
    expect(findDraft("project")?.sources).toEqual(["idea", "linked_team"]);
  });
});
