import { randomUUID } from "node:crypto";
import { activities } from "@jiaoji/activity/db";
import { contactGrants } from "@jiaoji/contact/db";
import { createContactApi } from "@jiaoji/contact/public";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { users } from "@jiaoji/identity/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, it, expect } from "vitest";
import { createActivityApi } from "./support/local/activity";
import { createEventApi, createEventModule, localSignups } from "./support/local/events";
import { createIdentityApi } from "./support/local/identity";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
const owner = randomUUID(),
  reader = randomUUID();
const clock = () => new Date("2027-01-10T10:00:00Z");
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
  await db.insert(users).values([
    { id: owner, displayName: "纸桥主办", handle: "paperhost" },
    { id: reader, displayName: "纸桥读者", handle: "paperguest" },
  ]);
}, 60000);
afterAll(async () => memory?.pg.close());

async function ready() {
  const { service } = createEventModule(db, async () => null, "https://jiaoji.test", { clock });
  const draft = await service.create(owner, {
    title: "纸桥折扇交流",
    description: "虚构展台与自由交流",
    starts_at: "2027-01-10T09:00:00Z",
    ends_at: "2027-01-10T11:00:00Z",
    location: "纸桥大厅",
  });
  const live = await service.publish(owner, draft.id);
  await service.join(reader, live.code!);
  return { event_id: draft.id, service };
}

it("活动内部读接口不能用旧公告或失效身份打开，活动编号不是广场帖子", async () => {
  const { event_id, service } = await ready();
  await service.update(owner, event_id, { announcement: "请到折纸桌" });
  const target = {
    kind: "announcement" as const,
    event_id,
    target_id: event_id,
    user_id: reader,
    version: 1,
  };
  const events = createEventApi(db);
  expect(await events.notificationTarget(target)).toEqual({ available: true });
  expect(await events.notificationTarget({ ...target, version: 2 })).toEqual({ available: false });
  await service.leave(reader, event_id);
  expect(await events.notificationTarget(target)).toEqual({ available: false });
});

function session(id: string) {
  return {
    id,
    title: "折纸交流",
    starts_at: clock().toISOString(),
    ends_at: null,
    track: "甲厅",
    location: "纸桥大厅",
    speaker: "",
    description: "",
  };
}

it("板块收到调场通知时，复核原场、本人收藏和当前版本，关闭后不再给出入口", async () => {
  const { event_id } = await ready();
  const target_id = randomUUID();
  const item = randomUUID();
  await db.insert(activities).values({
    id: target_id,
    eventId: event_id,
    kind: "schedule",
    kindVersion: 1,
    title: "折纸分会场",
    config: { items: [] },
    version: 5,
    state: { favorites: { [reader]: [item] }, revisions: { [item]: 4 } },
  });
  const target = { kind: "schedule" as const, event_id, target_id, user_id: reader, version: 4 };
  const api = createActivityApi(db, localSignups(db, clock), clock);
  expect(await api.notificationTarget(target)).toEqual({ available: false });
  await db
    .update(activities)
    .set({ config: { items: [session(item)] } })
    .where(eq(activities.id, target_id));
  expect(await api.notificationTarget(target)).toEqual({ available: true });
  for (const patch of [
    { event_id: randomUUID() },
    { version: 3 },
    { user_id: owner },
    { user_id: randomUUID() },
  ]) {
    expect(await api.notificationTarget({ ...target, ...patch })).toEqual({ available: false });
  }
  await db.update(activities).set({ open: false }).where(eq(activities.id, target_id));
  expect(await api.notificationTarget(target)).toEqual({ available: false });
});

it("联系服务通过内部接口只确认目标是否可读，双方离场、撤回后失效", async () => {
  const { event_id, service } = await ready();
  const target_id = randomUUID();
  const createdAt = new Date(clock().getTime() + 60000);
  await db.insert(contactGrants).values({
    id: target_id,
    eventId: event_id,
    requesterId: owner,
    targetId: reader,
    createdAt,
    via: "request",
    status: "pending",
  });
  const contact = createContactApi(db, randomUUID(), {
    identity: createIdentityApi(db),
    signups: localSignups(db),
    events: createEventApi(db),
    clock,
  });
  const target = {
    event_id,
    target_id,
    user_id: reader,
    kind: "introduction" as const,
    version: createdAt.getTime(),
  };
  expect(await contact.notificationTarget(target)).toEqual({ available: true });
  expect(await contact.notificationTarget({ ...target, user_id: owner })).toEqual({
    available: false,
  });
  await service.leave(reader, event_id);
  expect(await contact.notificationTarget(target)).toEqual({ available: false });
});
