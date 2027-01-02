import { afterEach, expect, it, vi } from "vitest";
import {
  EMPTY_EVENT_INFO,
  resolveEventSettings,
  type PublicEvent,
  type MemberHome,
  type EventSummary,
} from "@jiaoji/schema";
import {
  acceptsRegistration,
  canApply,
  capacityHint,
  joinLabel,
  signupHint,
  waiting,
} from "../src/invitation-state";
import { itemForPoster, posterAction, readPoster } from "../src/list-data";
import { countdown, eventDate } from "../src/member/time";

const event: PublicEvent = {
  code: "MAP234",
  status: "published",
  join_policy: "open",
  people_visibility: "members",
  registration: "open",
  settings: resolveEventSettings(null),
  info: { ...EMPTY_EVENT_INFO, title: "纸桥展", capacity: 10 },
  announcement: "",
  full: true,
  join_deadline: null,
  viewer: null,
};
const summary: EventSummary = {
  id: "791cb2d0-e4d4-4e68-ba36-2b1457ae6792",
  title: event.info.title,
  code: event.code,
  role: "member",
  state: "active",
  status: "published",
  location: "一楼大厅",
  starts_at: null,
  ends_at: null,
  member_count: 10,
};

afterEach(() => vi.unstubAllGlobals());

it("有上限默认排候补，关闭候补后明确满员；无上限不展示候补", () => {
  expect(joinLabel(event, false, null)).toBe("排候补");
  expect(canApply(event, false, null)).toBe(true);
  expect(signupHint(event)).toContain("候补成功后");
  const noQueue = { ...event, info: { ...event.info, waitlist_enabled: false } };
  expect(joinLabel(noQueue, false, null)).toBe("名额已满");
  expect(canApply(noQueue, false, "left")).toBe(false);
  expect(capacityHint(noQueue)).toBe("名额已满");
  const unlimited = { ...event, full: false, info: { ...event.info, capacity: null } };
  expect(signupHint(unlimited)).not.toContain("候补");
  expect(joinLabel(unlimited, false, "left")).toBe("报名");
});

it("审核通过时分配名额，满员仍可先申请；名单核对单独处理", () => {
  const review = { ...event, join_policy: "approval" as const };
  expect(joinLabel(review, false, null)).toBe("申请参加");
  expect(signupHint(review)).toContain("通过时");
  expect(acceptsRegistration(review)).toBe(true);
  const roster = { ...event, join_policy: "roster" as const, registration: "paused" as const };
  expect(acceptsRegistration(roster)).toBe(false);
  expect(joinLabel(roster, false, null)).toBe("核对名单并报名");
  expect(canApply(roster, false, null)).toBe(true);
  const signedIn = { ...roster, viewer: { role: null, state: null, event_id: null, duties: [] } };
  expect(canApply(signedIn, false, null)).toBe(false);
});

it.each(["waitlisted", "pending"] as const)(
  "%s 即使暂停也能查看和撤回，活动取消后禁止操作",
  (state) => {
    const paused = { ...event, registration: "paused" as const };
    expect(waiting(state)).toBe(true);
    expect(canApply(paused, false, state)).toBe(true);
    expect(canApply({ ...event, registration: "closed" }, false, state)).toBe(true);
    expect(canApply(event, true, state)).toBe(false);
    expect(joinLabel(event, true, state)).toBe("活动已结束");
    expect(posterAction({ ...summary, state, ends_at: "2001-01-10T00:00:00.000Z" })).toBe(
      "查看活动",
    );
    expect(canApply(paused, false, null)).toBe(false);
    expect(canApply({ ...event, status: "cancelled" }, false, state)).toBe(false);
    expect(joinLabel({ ...event, status: "cancelled" }, true, state)).toBe("活动已取消");
    expect(posterAction({ ...summary, state })).toBe("查看进度");
  },
);

it("结束、被移出、已入场都不能提交普通报名", () => {
  expect(canApply(event, true, null)).toBe(false);
  for (const state of ["active", "removed"] as const)
    expect(canApply(event, false, state)).toBe(false);
});

it("取消后不读旧海报，也不会显示进入活动", async () => {
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  for (const role of ["organizer", "member"] as const) {
    const item = { ...summary, role, status: "cancelled" as const };
    expect(posterAction(item)).not.toBe("进入活动");
    expect(await readPoster(item, new AbortController().signal)).toBeUndefined();
  }
  expect(request).not.toHaveBeenCalled();
});

it.each([
  { viewer: { role: "member", event_id: summary.id }, action: "查看取消说明" },
  { viewer: null, action: "查看取消说明" },
  { viewer: { role: "organizer", event_id: summary.id }, action: "查看与导出名单" },
])("读取海报时活动取消，按本人真实角色显示 $action", async ({ viewer, action }) => {
  const managed = { ...summary, role: "organizer" as const };
  vi.stubGlobal("fetch", async () => Response.json({ ...event, status: "cancelled", viewer }));
  const item = itemForPoster(managed, await readPoster(managed, new AbortController().signal));
  expect(item.status).toBe("cancelled");
  expect(posterAction(item)).toBe(action);
});

it("时间待定不会显示进行中或倒计时，手动推进活动按进行中显示", () => {
  const home = { poster: { time_pending: true, starts_at: null }, phase_gap: true } as MemberHome;
  expect(eventDate(home)).toBe("时间待定");
  expect(countdown(home)).toBe("报名中");
  home.poster.time_pending = false;
  home.poster.untimed = true;
  expect(eventDate(home)).toBe("进行中");
  home.ended = true;
  expect(eventDate(home)).toBe("活动已结束");
  home.status = "cancelled";
  expect(countdown(home)).toBe("活动已取消");
});
