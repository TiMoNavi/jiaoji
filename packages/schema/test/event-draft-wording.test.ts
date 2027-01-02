import { expect, it } from "vitest";
import { JOIN_POLICIES, joinOptions } from "../src/event";
import { EventDraftOp, eventPropose, isEventFactField } from "../src/mcp/event";

it("对话工具与表单使用同一组“谁能来”选项，修改时仍须提供主办方原话", () => {
  const { value, quote } = EventDraftOp.shape;
  expect(isEventFactField("join_policy")).toBe(true);
  expect(eventPropose.description).toContain("谁能来");
  expect(quote.description).toContain("谁能来");
  expect(value.description).toContain("谁能来");
  for (const policy of JOIN_POLICIES) {
    expect(value.description).toContain(policy + "（" + joinOptions[policy].label);
  }
});
