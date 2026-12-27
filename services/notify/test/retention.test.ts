import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { NotificationRequest, type ExportReminderKind } from "@jiaoji/schema";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { fixture } from "./fixture";
import { targetResolver } from "../src/targets";

let database: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  database = await createTestDb();
  db = database.db as unknown as Db;
}, 60000);
afterAll(async () => database?.pg.close());

function room(kind: ExportReminderKind = "export_ending") {
  const state = fixture(db);
  const { sources, event, first, request } = state;
  const managers = vi.fn(async () => ({ ids: [first, first] }));
  sources.signups.managers = managers;
  const reminder = { ...request, kind, target_id: event, recipient_ids: "managers" } as const;
  return { ...state, reminder, managers };
}

it("提醒只能发给管理者，不能指定其他成员或广播全场", () => {
  const { reminder, first } = room();
  expect(NotificationRequest.safeParse(reminder).success).toBe(true);
  for (const recipient_ids of ["active", [first], []]) {
    expect(NotificationRequest.safeParse({ ...reminder, recipient_ids }).success).toBe(false);
  }
  expect(NotificationRequest.safeParse({ ...reminder, kind: "announcement" }).success).toBe(false);
});

it.each([
  ["export_ending", "结束"],
  ["export_week", "7 天"],
  ["export_day", "24 小时"],
] as const)("%s 由活动服务复核，重复投递不重复提醒管理者", async (kind, word) => {
  const { first, second, event, sources, service, publish, reminder, managers } = room(kind);
  const provider = vi.fn(async () => ({ available: true }));
  const wrong = vi.fn(async () => ({ available: false }));
  sources.notificationTarget = targetResolver({ event: provider, activity: wrong, contact: wrong });
  await publish(reminder);
  await publish(reminder);
  expect(managers).toHaveBeenCalledWith({ event_id: event });
  const home = await service.summary(first, event);
  expect(home.unread_count).toBe(1);
  expect(home.items[0]?.title).toContain(word);
  expect(home.items[0]?.title).toContain("导出");
  expect(await service.summary(second, event)).toEqual({ unread_count: 0, items: [] });
  expect(await service.open(first, event, home.items[0]!.id)).toMatchObject({
    status: "available",
  });
  expect(provider).toHaveBeenCalledWith({
    kind,
    version: 1,
    event_id: event,
    target_id: event,
    user_id: first,
  });
  expect(wrong).not.toHaveBeenCalled();
});

it("延迟投递先查时效和本人权限，未授权、过时、非本场目标都不发送", async () => {
  const { first, second, event, managers, sources, service, publish, reminder } = room();
  managers.mockResolvedValue({ ids: [first, second] });
  sources.notificationTarget = async ({ user_id }) => ({ available: user_id === first });
  await publish(reminder);
  expect((await service.page(second, event)).items).toEqual([]);
  await publish({ ...reminder, version: 2, target_id: randomUUID() });
  expect((await service.page(first, event)).items).toHaveLength(1);
  sources.notificationTarget = async () => ({ available: false });
  await publish({ ...reminder, version: 3 });
  expect((await service.page(first, event)).items).toEqual([]);
  sources.notificationTarget = async () => ({ available: true });
  expect((await service.page(first, event)).items.map((item) => item.kind)).toEqual([
    "export_ending",
  ]);
});

it("权限或时间失效不保留旧提醒标题和未读数，其余页码与通知不受影响", async () => {
  const { first, event, service, publish, sources, reminder, request } = room("export_week");
  await publish(request);
  await publish(reminder);
  const before = await service.page(first, event);
  const id = before.items.find((item) => item.kind === "export_week")!.id;
  sources.notificationTarget = async ({ kind }) => ({ available: kind !== "export_week" });
  expect(await service.open(first, event, id)).toMatchObject({ status: "expired" });
  const page = await service.page(first, event, { limit: 1 });
  expect(page).toMatchObject({
    items: [{ kind: request.kind }],
    unread_count: 1,
    next_cursor: null,
  });
  expect((await service.summary(first, event)).items).toEqual(page.items);
});

it("投递接口短暂故障可重试。重试后已过期的提醒不会补发", async () => {
  const { first, event, sources, service, publish, reminder, time } = room("export_day");
  const check = vi
    .fn(async () => ({ available: false }))
    .mockRejectedValueOnce(new Error("稍后再试"));
  sources.notificationTarget = check;
  await publish(reminder);
  expect(await service.flush()).toBe(0);
  time.now += 61000;
  expect(await service.flush()).toBe(1);
  expect(check).toHaveBeenCalledTimes(2);
  expect((await service.page(first, event)).items).toEqual([]);
});
