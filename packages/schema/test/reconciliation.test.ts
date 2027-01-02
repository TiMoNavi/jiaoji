import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { MATCH_INTERNAL } from "../src/index";

it("见面反馈只接受本场和请求人，回传匿名汇总，不能另加筛选人或配对明细", () => {
  const { input, output, timeoutMs, retry } = MATCH_INTERNAL.feedbackSummary;
  const request = { event_id: randomUUID(), user_id: randomUUID() };
  expect(input.parse(request)).toEqual(request);
  expect(input.safeParse({ event_id: request.event_id }).success).toBe(false);
  expect(input.safeParse({ ...request, target_id: randomUUID() }).success).toBe(false);
  const section = { title: "见面与分享反馈", metrics: [{ label: "分档人数", value: "少于 5" }] };
  const response = { sections: [section] };
  expect(output.parse(response)).toEqual(response);
  expect(output.safeParse({ ...response, rows: [[randomUUID()]] }).success).toBe(false);
  expect(output.parse({ sections: [{ ...section, user_id: request.user_id }] })).toEqual(response);
  expect(retry).toBe(true);
  expect(timeoutMs).toBe(15_000);
});
