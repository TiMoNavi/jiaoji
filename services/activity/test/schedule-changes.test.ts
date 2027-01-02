import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { eq } from "drizzle-orm";
import { activities } from "../src/db";
import { scheduleChangeAvailable } from "../src/modules/schedule/changes";
import { createTestDb } from "@jiaoji/db/testing";
import { NotificationRequest, type ScheduleItem } from "@jiaoji/schema";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import {
  admin,
  conference,
  drawing,
  guest,
  opensAt,
  outsider,
  owner,
  paper,
  peer,
  staff,
} from "./fixtures/conference";

const missing = { code: "not_found" };
const denied = { code: "forbidden" };
const conflict = { code: "conflict" };

let storage: Awaited<ReturnType<typeof createTestDb>>;
let scene: ReturnType<typeof conference>;
beforeAll(async () => {
  storage = await createTestDb();
}, 60_000);
beforeEach(() => {
  scene = conference(storage.db as unknown as Db);
});
afterAll(async () => storage?.pg.close());

it("一个日程允许并行会场，只有管理者能改。嘉宾只能收藏本人安排", async () => {
  const board = await scene.schedule();
  expect(board).toMatchObject({ config: { items: [drawing, paper] } });
  for (const user of [staff, guest, peer]) {
    await expect(scene.edit(board, [], user)).rejects.toMatchObject(denied);
  }
  await expect(scene.favorite(outsider, board.id, drawing.id)).rejects.toMatchObject(missing);
  await expect(scene.favorite(guest, board.id, randomUUID())).rejects.toMatchObject(missing);
  await scene.act(guest, board.id, "favorite", { item_id: drawing.id, on: true, user_id: peer });
  expect(await scene.view(guest, board.id)).toMatchObject({ favorites: [drawing.id] });
  for (const user of [staff, peer, owner, admin]) {
    expect(await scene.view(user, board.id)).toMatchObject({ favorites: [] });
  }
  scene.members.delete(guest);
  await expect(scene.favorite(guest, board.id, paper.id)).rejects.toMatchObject(missing);
  await expect(scene.view(guest, board.id)).rejects.toMatchObject(missing);
});

it("并行场次可同时收藏，只提示本人的冲突；改期到相邻时间后自动消除", async () => {
  const board = await scene.schedule();
  await scene.favorite(guest, board.id, drawing.id);
  await scene.favorite(guest, board.id, paper.id);
  expect(await scene.view(guest, board.id)).toMatchObject({
    favorites: [drawing.id, paper.id],
    conflicts: [drawing.id, paper.id],
  });
  await scene.favorite(peer, board.id, drawing.id);
  expect(await scene.view(peer, board.id)).toMatchObject({ conflicts: [] });
  const later = { ...paper, starts_at: "2037-03-20T02:00:00Z", ends_at: null };
  await scene.edit(board, [drawing, later]);
  expect(await scene.view(guest, board.id)).toMatchObject({
    favorites: [drawing.id, paper.id],
    conflicts: [],
  });
  await expect(scene.edit(board, [drawing])).rejects.toMatchObject(conflict);
  await scene.favorite(guest, board.id, paper.id, false);
  expect(await scene.view(guest, board.id)).toMatchObject({
    favorites: [drawing.id],
    conflicts: [],
  });
});

it("未填结束时间按工具既有的一小时提示冲突，删除再重用旧编号不复活收藏", async () => {
  const board = await scene.schedule([{ ...drawing, ends_at: null }, paper]);
  await scene.favorite(guest, board.id, drawing.id);
  await scene.favorite(guest, board.id, paper.id);
  expect(await scene.view(guest, board.id)).toMatchObject({ conflicts: [drawing.id, paper.id] });
  const reduced = await scene.edit(board, [paper]);
  await scene.edit(reduced, [drawing, paper]);
  expect(await scene.view(guest, board.id)).toMatchObject({ favorites: [paper.id], conflicts: [] });
});

it("改期或调场只对仍在场的受影响收藏者发一条最小通知", async () => {
  const board = await scene.schedule();
  await scene.favorite(guest, board.id, drawing.id);
  await scene.favorite(guest, board.id, paper.id);
  await scene.favorite(peer, board.id, paper.id);
  await scene.favorite(staff, board.id, drawing.id);
  scene.members.delete(staff);
  const moved = { ...drawing, location: "北厅" };
  const revised = await scene.edit(board, [moved, paper]);
  const [message] = await scene.notices();
  expect(NotificationRequest.parse(message)).toEqual({
    event_id: scene.id,
    kind: "schedule",
    target_id: board.id,
    version: revised.version,
    recipient_ids: [guest],
    occurred_at: new Date(opensAt).toISOString(),
  });
  expect(JSON.stringify(message)).not.toContain(moved.location);
  expect(JSON.stringify(message)).not.toContain(moved.speaker);
  const both = [
    { ...moved, starts_at: "2037-03-20T09:15:00+08:00" },
    { ...paper, track: "丙场" },
  ];
  const latest = await scene.edit(revised, both);
  const next = (await scene.notices()).map((item) => NotificationRequest.parse(item));
  expect(next).toHaveLength(2);
  const update = next.find((item) => item.version === latest.version);
  expect(update?.recipient_ids).toHaveLength(2);
  expect(update?.recipient_ids).toEqual(expect.arrayContaining([guest, peer]));
  await expect(scene.edit(revised, both)).rejects.toMatchObject({ code: "conflict" });
  expect(await scene.notices()).toHaveLength(2);
});

it("只改描述、重排、等价时区或没有收藏者都不提醒", async () => {
  const first = await scene.schedule();
  await scene.favorite(guest, first.id, drawing.id);
  const same = {
    ...drawing,
    description: "题要",
    starts_at: "2037-03-20T01:00:00Z",
    ends_at: "2037-03-20T02:00:00Z",
  };
  const second = await scene.edit(first, [{ ...paper, location: "北厅" }, same]);
  const third = await scene.service.update(owner, scene.id, first.id, {
    version: second.version,
    title: "更新议程",
  });
  await scene.favorite(guest, first.id, drawing.id, false);
  await scene.edit(third, [{ ...drawing, location: "另一间" }, paper]);
  expect(await scene.notices()).toEqual([]);
});

it("日程替换要先满足下游分场关系，更新失败不投递", async () => {
  const board = await scene.schedule();
  await scene.checkin(board.id, paper.id);
  await scene.favorite(peer, board.id, drawing.id);
  const next: ScheduleItem = { ...drawing, ends_at: "2037-03-20T10:30:00+08:00" };
  await expect(scene.edit(board, [next], admin)).rejects.toMatchObject({
    code: "validation_failed",
  });
  const list = await scene.service.list(peer, scene.id);
  expect(list.items.find((item) => item.id === board.id)).toMatchObject({
    version: board.version,
    config: { items: [drawing, paper] },
  });
  expect(await scene.notices()).toEqual([]);
  await scene.edit(board, [next, paper]);
  expect(await scene.notices()).toMatchObject([{ recipient_ids: [peer] }]);
});

it("改期通知按人、会场、版本和当前访问资格复验", async () => {
  const board = await scene.schedule();
  await scene.favorite(guest, board.id, drawing.id);
  await scene.favorite(peer, board.id, paper.id);
  const moved = { ...drawing, location: "新东厅" };
  const revised = await scene.edit(board, [moved, paper]);
  const target = { ...NotificationRequest.parse((await scene.notices())[0]), user_id: guest };
  const latest = async () => {
    const [row] = await storage.db.select().from(activities).where(eq(activities.id, board.id));
    return row;
  };
  const first = await latest();
  expect(scheduleChangeAvailable(first, target, true)).toBe(true);
  expect(scheduleChangeAvailable(first, target, false)).toBe(false);
  expect(scheduleChangeAvailable(undefined, target, true)).toBe(false);
  expect(scheduleChangeAvailable(first, { ...target, event_id: owner }, true)).toBe(false);
  expect(scheduleChangeAvailable(first, { ...target, target_id: owner }, true)).toBe(false);
  expect(scheduleChangeAvailable(first, { ...target, kind: "approval" }, true)).toBe(false);
  expect(scheduleChangeAvailable(first, { ...target, user_id: peer }, true)).toBe(false);
  await scene.favorite(guest, board.id, drawing.id, false);
  expect(scheduleChangeAvailable(await latest(), target, true)).toBe(false);
  await scene.favorite(guest, board.id, drawing.id);
  const unrelated = await scene.edit(revised, [moved, { ...paper, location: "西楼" }]);
  expect(scheduleChangeAvailable(await latest(), target, true)).toBe(true);
  const newest = await scene.edit(unrelated, [drawing, paper]);
  expect(scheduleChangeAvailable(await latest(), target, true)).toBe(false);
  const current = { ...target, version: newest.version };
  expect(scheduleChangeAvailable(await latest(), current, true)).toBe(true);
  await scene.service.update(owner, scene.id, board.id, { version: newest.version, open: false });
  expect(scheduleChangeAvailable(await latest(), current, true)).toBe(false);
});

it("同一事务内写通知失败，地点和版本都要保留原值", async () => {
  const board = await scene.schedule();
  await scene.favorite(guest, board.id, drawing.id);
  await storage.pg.exec(`CREATE FUNCTION shared.refuse_notice() RETURNS trigger AS $$
    BEGIN RAISE EXCEPTION '虚构发件故障'; END; $$ LANGUAGE plpgsql;
    CREATE TRIGGER refuse_notice BEFORE INSERT ON shared.outbox
      FOR EACH ROW WHEN (NEW.key='${scene.id}') EXECUTE FUNCTION shared.refuse_notice();`);
  await expect(scene.edit(board, [{ ...drawing, location: "楼上" }, paper])).rejects.toThrow();
  expect(await scene.notices()).toEqual([]);
  const { items } = await scene.service.list(guest, scene.id);
  expect(items[0]).toMatchObject({ version: board.version, config: { items: [drawing, paper] } });
});
