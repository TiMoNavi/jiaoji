import { expect, it } from "vitest";
import {
  EVENT_INTERNAL,
  JOIN_POLICIES,
  ROSTER_INTERNAL,
  RosterClaimResult,
  RosterLookup,
  RosterSettings,
} from "../src/index";

const event_id = "33000000-0000-4000-a000-000000000003";
const title = "纸桥共创日";
const methods = ["student_code"];

it("普通报名有三种方式，直通和只填资料都是明确选择", () => {
  expect(JOIN_POLICIES).toEqual(["open", "approval", "roster"]);
  expect(RosterSettings.parse({ admits: false })).toEqual({ admits: false });
  expect(RosterSettings.safeParse({ admits: "false" }).success).toBe(false);
  expect(RosterLookup.parse({ event_id, title, methods, admits: true }).admits).toBe(true);
});

it("核验成功和已经入场可以不同，结果不缺实际状态", () => {
  const claim = { state: "claimed", event_id, prefill: null };
  expect(RosterClaimResult.safeParse(claim).success).toBe(false);
  expect(RosterClaimResult.parse({ ...claim, admitted: false }).admitted).toBe(false);
});

it("配置和发布核对实时状态，只在内部交换必要字段", () => {
  const event = { id: event_id, title, ends_at: null, status: "draft", join_policy: "roster" };
  expect(EVENT_INTERNAL.brief.output.parse({ event })).toEqual({ event });
  const state = { configured: true, admits: true, ready: false };
  expect(
    ROSTER_INTERNAL.enrollment.output.parse({ ...state, entries: [{ name: "虚构林禾" }] }),
  ).toEqual(state);
  for (const oldMethod of ["beginJoin", "finishJoin", "beginRosterChange", "finishRosterChange"]) {
    expect(EVENT_INTERNAL).not.toHaveProperty(oldMethod);
  }
  expect(EVENT_INTERNAL.brief.output.parse({ event, token: event_id })).toEqual({ event });
});
