import { describe, expect, it } from "vitest";
import { canInEvent, eventRoleOf, memberCan, registrationState } from "../src";

const cases = [
  ["创建者", { role: "organizer", duties: [] }, [true, true, true]],
  ["管理员", { role: "member", duties: ["admin"] }, [false, true, true]],
  ["工作人员", { role: "member", duties: ["staff"] }, [false, false, true]],
  ["评委", { role: "member", duties: ["judge"] }, [false, false, false]],
  ["嘉宾", { role: "member", duties: ["guest"] }, [false, false, false]],
  ["成员", { role: "member" }, [false, false, false]],
  ["不认识的身份", { role: "", duties: ["admin"] }, [false, false, false]],
] as const;

describe("活动权限矩阵", () => {
  it.each(cases)("%s", (_, who, expected) => {
    expect((["own", "manage", "onsite"] as const).map((p) => canInEvent(who, p))).toEqual(expected);
  });

  it("管理员对外按主办方对待", () => {
    expect(eventRoleOf({ role: "member", duties: ["admin"] })).toBe("organizer");
    expect(eventRoleOf({ role: "member", duties: ["staff"] })).toBe("member");
  });
});

it.each(["ends_at", "join_deadline"])("%s 到时即关闭，早一毫秒仍按普通暂停开关判断", (field) => {
  const boundary = "2027-04-12T18:00:00+08:00";
  const event = {
    ends_at: null,
    join_deadline: null,
    [field]: boundary,
    registration_paused: false,
  };
  const before = new Date(Date.parse(boundary) - 1);
  expect(registrationState(event, before)).toBe("open");
  expect(registrationState({ ...event, registration_paused: true }, before)).toBe("paused");
  expect(registrationState(event, new Date(boundary))).toBe("closed");
  expect(registrationState({ ...event, registration_paused: true }, new Date(boundary))).toBe(
    "closed",
  );
});

it.each(["pending", "left", "removed"])("%s 的旧职责不具备本场管理权限或现场权限", (state) => {
  const member = { state, role: "member", duties: ["admin", "staff", "guest", "judge"] };
  for (const action of ["own", "manage", "onsite"] as const) {
    expect(memberCan(member, action)).toBe(false);
  }
});

it("兼任评委、嘉宾的工作人员只能做现场操作，不能读取管理资料", () => {
  const helper = { role: "member", state: "active", duties: ["staff", "judge", "guest"] };
  expect(memberCan(helper, "onsite")).toBe(true);
  expect(memberCan(helper, "manage")).toBe(false);
  expect(eventRoleOf(helper)).toBe("member");
});
