import { randomUUID } from "node:crypto";
import { ASSISTANT_INTERNAL, MATCH_INTERNAL } from "@jiaoji/schema";
import { expect, it } from "vitest";

const workshop = { event_id: randomUUID(), user_id: randomUUID() };

it("本场助手开关只返回可用性，不带配置、工具和旧标题", () => {
  const method = ASSISTANT_INTERNAL.matchEnabled;
  expect(method.input.parse(workshop)).toEqual(workshop);
  const request = { ...workshop, include_activity: true, selected_event: true };
  expect(method.input.parse(request)).toEqual(request);
  expect(method.output.parse({ enabled: true })).toEqual({ enabled: true });
  const flags = { enabled: false, activity: true };
  expect(method.output.parse(flags)).toEqual(flags);
  expect(method.output.safeParse({ ...flags, tools: ["match.find"] }).success).toBe(false);
  expect(method.output.safeParse({ enabled: true, title: "纸桥工坊" }).success).toBe(false);
});

it("回看凭本人、本场、对话和旧候选用户编号复核，不允许缺少证据要求或回传推荐正文", () => {
  const history = {
    ...workshop,
    session_id: randomUUID(),
    expected_ids: [randomUUID()],
    require_history: true,
  };
  const { input, output } = MATCH_INTERNAL.sessionVisible;
  expect(input.parse(history)).toEqual(history);
  expect(input.safeParse({ ...history, expected_ids: ["某位成员"] }).success).toBe(false);
  expect(input.safeParse({ ...history, require_history: undefined }).success).toBe(false);
  expect(input.safeParse({ ...history, expected_ids: Array(301).fill(randomUUID()) }).success).toBe(
    false,
  );
  expect(output.parse({ visible: false })).toEqual({ visible: false });
  expect(output.safeParse({ visible: true, reason: "纸桥结构" }).success).toBe(false);
});
