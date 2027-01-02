import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { ROSTER_INTERNAL } from "../src/index";

const event_id = randomUUID();
const token = randomUUID();
const user_ids = Array.from({ length: 300 }, () => randomUUID());
it("批量入场核验只交换本场的标识，不开放题目和回答", () => {
  const { input, output } = ROSTER_INTERNAL.beginRegistration;
  expect(input.parse({ event_id, user_ids })).toEqual({ event_id, user_ids });
  expect(input.safeParse({ event_id, user_ids: [] }).success).toBe(false);
  expect(input.safeParse({ event_id, user_ids: [...user_ids, ...user_ids] }).success).toBe(false);
  expect(output.parse({ token, eligible: user_ids })).toEqual({ token, eligible: user_ids });
  expect(output.safeParse({ token, eligible: user_ids, answers: [] }).success).toBe(false);
});
it("临时核验不隐式重发写请求，结束只用操作标识", () => {
  expect(ROSTER_INTERNAL.beginRegistration.retry).not.toBe(true);
  expect(ROSTER_INTERNAL.finishRegistration.input.parse({ token })).toEqual({ token });
  expect(ROSTER_INTERNAL.finishRegistration.input.safeParse({ event_id }).success).toBe(false);
});
