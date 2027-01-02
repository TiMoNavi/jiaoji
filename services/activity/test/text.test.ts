import { expect, it } from "vitest";
import { assertBefore, rejectContacts } from "../src/text";

it("本场成员可见的项目和队伍文案不夹带联系方式", () => {
  expect(() => rejectContacts("找声音设计师", "可以周末做演示")).not.toThrow();
  expect(() => rejectContacts("找声音设计师", "写信给 demo@example.com")).toThrow(/邮箱/);
});
it("截止时刻仍能提交，下一毫秒才拦截", () => {
  const end = new Date("2026-12-20T12:00:00Z");
  expect(() => assertBefore(null, end, "组队")).not.toThrow();
  expect(() => assertBefore(end.toISOString(), end, "组队")).not.toThrow();
  expect(() => assertBefore(end.toISOString(), new Date(+end + 1), "组队")).toThrow(
    "组队已经截止了",
  );
});
