import { randomUUID } from "node:crypto";
import { outbox, type Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { outboxMessage } from "@jiaoji/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { conference, drawing, guest, owner, peer, staff } from "./fixtures/conference";

let storage: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  storage = await createTestDb();
  db = storage.db as unknown as Db;
}, 60_000);
afterAll(async () => storage?.pg.close());

const topic = "activity.checkin.changed";
async function changes(key: string) {
  const fields = { topic: outbox.topic, key: outbox.key, payload: outbox.payload };
  const rows = await db.select(fields).from(outbox).where(eq(outbox.key, key));
  return rows.filter((row) => row.topic === topic);
}

it("首次扫码、补签和撤销按实际变化发信，不包含签到人、板块、凭据和签到记录", async () => {
  const room = conference(db);
  const board = await room.checkin();
  const { token } = await room.code(staff, board.id);
  const change = { topic, key: room.id, payload: { event_id: room.id } };
  const request = randomUUID();
  await room.scan(guest, board.id, token, request);
  await room.scan(guest, board.id, token, request);
  await room.scan(guest, board.id, token);
  expect(await changes(room.id)).toEqual([change]);
  await room.mark(owner, board.id, peer);
  await room.mark(owner, board.id, peer);
  expect(await changes(room.id)).toEqual([change, change]);
  await room.mark(owner, board.id, peer, false);
  await room.mark(owner, board.id, peer, false);
  expect(await changes(room.id)).toEqual([change, change, change]);
});

it("无效签到、收藏日程和新建板块不触发到场刷新", async () => {
  const room = conference(db);
  const board = await room.checkin();
  const schedule = await room.schedule();
  await expect(room.scan(guest, board.id, "invalid")).rejects.toMatchObject({
    code: "validation_failed",
  });
  await room.favorite(guest, schedule.id, drawing.id);
  expect(await changes(room.id)).toEqual([]);
});

it("管理页按板块实例重读，重复扫码、未生效操作与失败写入不发提醒", async () => {
  const room = conference(db);
  const board = await room.checkin();
  const { token } = await room.code(staff, board.id);
  const request = randomUUID();
  await expect(room.scan(guest, board.id, "invalid")).rejects.toMatchObject({
    code: "validation_failed",
  });
  await room.scan(guest, board.id, token, request);
  await room.scan(guest, board.id, token, request);
  await room.scan(guest, board.id, token);
  await room.service.update(owner, room.id, board.id, { version: board.version, open: false });
  await room.service.remove(owner, room.id, board.id);
  const rows = await db.select().from(outbox).where(eq(outbox.key, room.id));
  const changes = rows.filter((item) => item.topic === "activity.instance.changed");
  // 新建、签到、关闭、删除各一次。
  expect(changes.map((item) => item.payload)).toEqual(
    Array(4).fill({ event_id: room.id, activity_id: board.id }),
  );
});

it("领域契约拒绝多带签到人和明细", () => {
  const event_id = randomUUID();
  const unsafe = { event_id, user_id: guest, detail: "不应出现在通知中" };
  expect(outboxMessage(topic, event_id, { event_id })).toEqual({
    topic,
    key: event_id,
    payload: { event_id },
  });
  expect(() => outboxMessage(topic, event_id, unsafe)).toThrow();
});
