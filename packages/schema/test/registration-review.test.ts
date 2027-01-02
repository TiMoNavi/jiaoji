import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { RegistrationBatch, RegistrationEligibleIds, ROSTER_INTERNAL } from "../src/index";

const event_id = randomUUID();
const token = randomUUID();
const user_ids = Array.from({ length: 300 }, () => randomUUID());
it("批量入场核验只交换本场的标识，不开放题目和回答", () => {
  const input = { eventId: event_id, userIds: user_ids };
  expect(RegistrationBatch.parse(input)).toEqual(input);
  expect(RegistrationBatch.safeParse({ ...input, userIds: [] }).success).toBe(false);
  expect(
    RegistrationBatch.safeParse({ ...input, userIds: [...user_ids, ...user_ids] }).success,
  ).toBe(false);
  expect(RegistrationEligibleIds.parse(user_ids)).toEqual(user_ids);
  expect(RegistrationEligibleIds.safeParse({ eligible: user_ids, answers: [] }).success).toBe(
    false,
  );
  expect(RegistrationBatch.safeParse({ ...input, answers: [] }).success).toBe(false);
});
it("不再向网络开放临时登记与结束核验，更不会重发", () => {
  expect(ROSTER_INTERNAL).not.toHaveProperty("beginRegistration");
  expect(ROSTER_INTERNAL).not.toHaveProperty("finishRegistration");
  expect(RegistrationBatch.safeParse({ event_id, token }).success).toBe(false);
  expect(RegistrationBatch.safeParse({ eventId: event_id, userIds: user_ids, token }).success).toBe(
    false,
  );
});
