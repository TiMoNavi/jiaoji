import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import { ActivityPresetStatus, SIGNUP_DIRECTORY } from "../src";

test("管理摘要区分板块开关和配置状态，仍可读取旧摘要", () => {
  const row = { id: randomUUID(), kind: "schedule", title: "日程", open: true, links: {} };
  const setup = (activity: unknown) =>
    ActivityPresetStatus.parse({ created: true, activities: [activity], issues: [] });
  expect(setup(row).activities).toEqual([row]);
  for (const configured of [false, true]) {
    const entry = { ...row, configured };
    expect(setup(entry).activities).toEqual([entry]);
  }
});

test("名单范围复查只允许显式请求，不能由调用者指定结果或传入原来的范围", () => {
  const { input, output } = SIGNUP_DIRECTORY.people;
  const read = { code: "RIVER6", user_id: null };
  const revision = "a".repeat(64);
  expect(input.parse(read)).toEqual(read);
  expect(input.parse({ ...read, scope_only: true })).toMatchObject({ scope_only: true });
  for (const invalid of [{ scope_only: false }, { insider: true }, { scope_revision: revision }])
    expect(input.safeParse({ ...read, ...invalid }).success).toBe(false);
  const scope = { visible: true, insider: false, visibility: "public", items: [], total: 0 };
  expect(output.parse({ ...scope, scope_revision: revision }).scope_revision).toBe(revision);
  expect(output.safeParse({ ...scope, scope_revision: "bad" }).success).toBe(false);
});
