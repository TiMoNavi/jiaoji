import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { NotificationRequest } from "@jiaoji/schema";
import { afterAll, beforeAll, expect, it } from "vitest";
import { fixture } from "./fixture";

let database: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  database = await createTestDb();
  db = database.db as unknown as Db;
}, 60_000);
afterAll(async () => database?.pg.close());

it("同场不同板块每人十分钟至多一次，重放不再发，其他提醒不被吞掉", async () => {
  const { first, second, event, service, time, publish, request } = fixture(db);
  const item = { ...request, kind: "activity_update" as const, recipient_ids: [first] };
  await publish(item);
  time.now += 599_999;
  const other = { ...item, target_id: randomUUID(), recipient_ids: [first, second] };
  await publish(other);
  expect((await service.page(first, event)).items).toHaveLength(1);
  expect((await service.page(second, event)).items).toHaveLength(1);
  time.now++;
  await publish(item);
  await publish({ ...item, version: 2, recipient_ids: [first, second] });
  await publish(request);
  const page = await service.page(first, event);
  expect(page.items).toHaveLength(3);
  expect(page.items.filter((x) => x.kind === "activity_update")).toHaveLength(2);
  expect((await service.page(second, event)).items).toHaveLength(2);
});

it("投递重查开关与有效成员，不允许指定正文、地址或动态收件人", async () => {
  const { first, second, event, service, sources, publish, request } = fixture(db);
  const item = { ...request, kind: "activity_update" as const };
  sources.notificationTarget = async ({ user_id }) => ({ available: user_id === first });
  await publish(item);
  expect((await service.page(second, event)).items).toHaveLength(0);
  const entry = (await service.page(first, event)).items[0]!;
  expect(entry).toMatchObject({ kind: "activity_update", title: "主办方开放了新的活动内容" });
  for (const extra of [{ title: "自己的标题" }, { url: "/other" }, { recipient_ids: "active" }])
    expect(NotificationRequest.safeParse({ ...item, ...extra }).success).toBe(false);
  sources.notificationTarget = async () => ({ available: false });
  await expect(service.open(first, event, entry.id)).resolves.toMatchObject({ status: "expired" });
});

for (const kind of ["report_result", "announcement"] as const) {
  it(kind + " 的原入口只能在打开时由当前权限查询返回，旧投递不可伪造", async () => {
    const { first, event, service, sources, publish, request } = fixture(db);
    const instance_id = randomUUID();
    const item = { ...request, kind, recipient_ids: [first] };
    expect(NotificationRequest.safeParse({ ...item, instance_id }).success).toBe(false);
    await publish(item);
    const id = (await service.page(first, event)).items[0]!.id;
    sources.notificationTarget = async () => ({ available: true, instance_id });
    expect(await service.open(first, event, id)).toMatchObject({
      status: "available",
      target: { instance_id },
    });
    sources.notificationTarget = async () => ({ available: false, instance_id });
    const closed = await service.open(first, event, id);
    expect(closed.status).toBe("expired");
    expect(closed).not.toHaveProperty("target");
  });
}
