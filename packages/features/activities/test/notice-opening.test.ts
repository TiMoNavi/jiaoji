import { randomUUID } from "node:crypto";
import { it, vi, expect } from "vitest";
import type { NotificationTarget } from "@jiaoji/schema";
import type { Team } from "../src/activity-types";
import { openingConfirmation, toggleActivity } from "../src/manage/panel";
import { selectionFor, activityLink } from "../src/activity-link";

vi.mock(import("@jiaoji/schema"), async (load) => {
  const original = await load();
  return {
    ...original,
    blockDefinition: (key: Parameters<typeof original.blockDefinition>[0]) => {
      const found = original.blockDefinition(key);
      return key === "team" ? { ...found, notifications: ["activity_update"] } : found;
    },
  };
});
const eventId = randomUUID();
const id = randomUUID();
const config = { max_size: 4, closes_at: null, notify: true };
const team: Team = {
  kind: "team",
  id,
  open: true,
  title: "蓝桥队",
  version: 9,
  config,
  links: {},
  data: { teams: [], my_team_id: null, applied: [] },
};
const clock = { now: Date.now(), ended: false, draft: false, zone: "Asia/Shanghai" };
const notice: NotificationTarget = {
  kind: "activity_update",
  target_id: id,
  event_id: eventId,
  version: team.version,
};
const second = { ...team, id: randomUUID() };

it("通知只打开原实例的相同版本，过期或停用时不替换成另一项", () => {
  const link = new URL(
    "https://example.test/event?activity=" +
      id +
      "&notice_event=" +
      eventId +
      "&notice_version=9&notice=activity_update#team",
  );
  expect(activityLink(eventId, "team", link).notice).toEqual(notice);
  expect(activityLink(randomUUID(), "team", link).notice).toBeNull();
  expect(selectionFor([second, team], second.id, false, notice)).toBe(team);
  for (const entry of [
    { ...team, version: 10 },
    { ...team, open: false },
    { ...team, config: { ...team.config, closes_at: new Date(0).toISOString() } },
  ]) {
    expect(selectionFor([second, entry], second.id, false, notice)).toBeUndefined();
  }
  link.searchParams.append("activity", second.id);
  expect(activityLink(eventId, "team", link).notice).toBeNull();
});
it("开放才问是否提醒，说明限频，未到时段不许诺发送", () => {
  const closed = { ...team, open: false };
  expect(openingConfirmation(team, clock)).toBeUndefined();
  expect(
    openingConfirmation({ ...closed, config: { max_size: 4, closes_at: null } }, clock),
  ).toBeUndefined();
  expect(openingConfirmation(closed, clock)).toContain("10 分钟");
  const later = { ...config, opens_at: new Date(clock.now + 60000).toISOString() };
  const past = { ...config, closes_at: new Date(clock.now).toISOString() };
  for (const item of [later, past])
    expect(openingConfirmation({ ...closed, config: item }, clock)).toContain("不会发送");
  for (const status of [{ draft: true }, { ended: true }])
    expect(openingConfirmation(closed, { ...clock, ...status })).toContain("不会发送");
});

it("列表开关也须先确认站内提醒，取消时不写入板块", () => {
  const confirm = vi.fn(() => false);
  const run = vi.fn();
  vi.stubGlobal("window", { confirm });
  try {
    toggleActivity({ activity: { ...team, open: false }, clock, run, eventId });
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("10 分钟"));
    expect(run).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});
