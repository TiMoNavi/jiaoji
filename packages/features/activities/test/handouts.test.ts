import { expect, it } from "vitest";
import type { Schedule } from "../src/activity-types";
import { handoutEntry, handoutAccess, scheduleWithFiles, withdrawsHandouts } from "../src/handouts";

const id = (n: number) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const talk = {
  id: id(1),
  title: "雨后样方记录",
  speaker: "陈沅",
  description: "复测一处溪流样方。",
  track: "东厅",
  starts_at: "2031-09-16T05:00:00.000Z",
  ends_at: null,
  location: "二楼",
};
const other = { ...talk, id: id(2), title: "林下调查" };
const schedule: Schedule = {
  id: id(10),
  title: "学术报告",
  kind: "schedule",
  open: true,
  version: 1,
  links: {},
  config: { items: [talk, other] },
  data: { favorites: [talk.id] },
};
function withFiles(entry = id(4)): Schedule {
  return { ...schedule, data: { ...schedule.data, handouts: { [talk.id]: entry } } };
}
const live = { draft: false, ended: false };
const ended = { ...live, ended: true };

it("日程没有资料时不请求附件，撤回、已删除的环节和错误的位置都不回退到环节号", () => {
  expect(scheduleWithFiles(schedule)).toBeUndefined();
  const deleted = { ...withFiles(), config: { items: [other] } };
  expect(scheduleWithFiles(deleted)).toBeUndefined();
  expect(scheduleWithFiles(withFiles("invalid"))).toBeUndefined();
  expect(handoutEntry(schedule, talk.id)).toBeUndefined();
  expect(handoutEntry(withFiles(), other.id)).toBeUndefined();
});

it("前后两轮授权按各自的附件位置读取，换厅和收藏都不改授权", () => {
  const original = withFiles();
  expect(scheduleWithFiles(original)).toBe(original.id);
  expect(handoutEntry(original, talk.id)).toBe(id(4));
  const renewed = withFiles(id(5));
  renewed.data.favorites = [];
  expect(handoutEntry(renewed, talk.id)).toBe(id(5));
  const moved = { ...talk, track: "西厅", location: "一楼" };
  const retimed = { ...talk, starts_at: "2031-09-16T06:00:00Z" };
  expect(withdrawsHandouts(original, talk, moved)).toBe(false);
  expect(withdrawsHandouts(original, talk, retimed)).toBe(false);
  expect(
    withdrawsHandouts(original, talk, { ...talk, speaker: " 陈沅 ", title: " 雨后样方记录 " }),
  ).toBe(false);
});

it("并行会场分开授权，撤回一份不影响另一场的资料", () => {
  const current = withFiles();
  current.data.handouts = { [talk.id]: id(4), [other.id]: id(5) };
  expect(handoutEntry(current, talk.id)).toBe(id(4));
  expect(handoutEntry(current, other.id)).toBe(id(5));
  current.data.handouts = { [other.id]: id(5) };
  expect(handoutEntry(current, talk.id)).toBeUndefined();
  expect(scheduleWithFiles(current)).toBe(current.id);
  expect(handoutEntry(current, other.id)).toBe(id(5));
  expect(current.data.favorites).toEqual([talk.id]);
});

it("改讲者、改标题、删环节前提示授权将撤回，未获授权或新加环节不误提示", () => {
  const current = withFiles();
  expect(withdrawsHandouts(current, talk, { ...talk, title: "新报告" })).toBe(true);
  expect(withdrawsHandouts(current, talk, { ...talk, speaker: "" })).toBe(true);
  expect(withdrawsHandouts(current, talk)).toBe(true);
  expect(withdrawsHandouts(current, other)).toBe(false);
  expect(withdrawsHandouts(current, undefined, talk)).toBe(false);
});

it("只有活动已发布、还没结束且日程开启才可开通或上传，已授权可会后查阅和撤下", () => {
  expect(handoutAccess(schedule, talk.id, live)).toMatchObject({ enable: true, upload: false });
  expect(handoutAccess(withFiles(), talk.id, live)).toMatchObject({
    enable: false,
    upload: true,
    read: true,
    revoke: true,
  });
  expect(handoutAccess(schedule, talk.id, ended)).toMatchObject({ enable: false, upload: false });
  expect(handoutAccess(withFiles(), talk.id, ended)).toMatchObject({
    read: true,
    upload: false,
    revoke: true,
  });
  const closed = { ...withFiles(), open: false };
  expect(scheduleWithFiles(closed)).toBeUndefined();
  expect(handoutAccess(closed, talk.id, live)).toMatchObject({
    read: false,
    enable: false,
    upload: false,
    revoke: true,
  });
  expect(scheduleWithFiles(withFiles(), true)).toBeUndefined();
  expect(handoutAccess(schedule, talk.id, { ...live, draft: true })).toMatchObject({
    enable: false,
    read: false,
    upload: false,
  });
});
