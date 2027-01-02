import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { beforeAll, afterAll, beforeEach, expect, it } from "vitest";
import { createTestDb } from "@jiaoji/db/testing";
import { outbox, type Db } from "@jiaoji/db";
import { EVENT_INTERNAL, NotificationRequest, type NotificationTarget } from "@jiaoji/schema";
import { events } from "../src/db";
import { createEventApi } from "../src/public";
import { sendRetentionReminders } from "../src/retention";
import { phaseServer, owner, admin, peer } from "./fixtures/phase-app";
import { riverStudio } from "./fixtures/phase-samples";

const day = 24 * 60 * 60 * 1000;
const iso = (ms: number) => new Date(ms).toISOString();
let end = Date.UTC(2036, 0, 1),
  now: number;
let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
let server: ReturnType<typeof phaseServer>;
let api: ReturnType<typeof createEventApi>;
const clock = () => new Date(now);
const send = () => sendRetentionReminders(db, clock);

beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
  server = phaseServer(db, clock);
  api = createEventApi(server.service, server.plaza);
}, 60000);
afterAll(async () => memory?.pg.close());
beforeEach(() => {
  // 给每个样例选更早一场，上一例不会占用本场的待清理页。
  end -= 60 * day;
  now = end - 2 * day;
});

async function makeEvent(live = true) {
  const draft = await server.service.create(owner, {
    ...riverStudio,
    starts_at: iso(end - day / 2),
    ends_at: iso(end),
  });
  if (live) await server.service.publish(owner, draft.id);
  return draft.id;
}

async function messages(id: string) {
  const rows = await db
    .select()
    .from(outbox)
    .where(and(eq(outbox.key, id), eq(outbox.topic, "notification.requested")))
    .orderBy(outbox.id);
  return rows.map((row) => NotificationRequest.parse(row.payload));
}

function available(item: NotificationTarget, user_id = owner) {
  const { event_id, target_id, kind, version } = item;
  return api
    .notificationTarget({ event_id, target_id, kind, version, user_id })
    .then((reply) => reply.available);
}

it("三个窗口都左闭右开，并发与重复扫描只各提醒一次，满 30 天后不再投递", async () => {
  const id = await makeEvent();
  now = end - day - 1;
  expect(await send()).toBe(0);
  now++;
  expect((await Promise.all([send(), send()])).sort()).toEqual([0, 1]);
  const first = (await messages(id))[0]!;
  expect(first).toMatchObject({
    event_id: id,
    target_id: id,
    kind: "export_ending",
    recipient_ids: "managers",
  });
  expect(await available(first, admin)).toBe(true);
  expect(await available(first, peer)).toBe(false);
  expect(await available({ ...first, target_id: randomUUID() })).toBe(false);
  now = end;
  expect(await available(first)).toBe(false);
  now = end + 23 * day - 1;
  expect(await send()).toBe(0);
  now++;
  expect(await send()).toBe(1);
  now = end + 29 * day - 1;
  expect(await send()).toBe(0);
  now++;
  expect(await send()).toBe(1);
  const all = await messages(id);
  expect(all.map((item) => item.kind)).toEqual(["export_ending", "export_week", "export_day"]);
  expect(await available(all[1]!)).toBe(false);
  expect(await available(all[2]!)).toBe(true);
  now = end + 30 * day;
  expect(await available(all[2]!)).toBe(false);
  expect(await send()).toBe(0);
});

it("错过窗口不追发，清理前最后一天恢复时只提醒这一天", async () => {
  const id = await makeEvent();
  const draft = await makeEvent(false);
  const withoutEnd = await makeEvent();
  await db
    .update(events)
    .set({ info: { ...(await server.service.get(owner, withoutEnd)).info, ends_at: null } })
    .where(eq(events.id, withoutEnd));
  now = end + 30 * day - 1;
  expect(await send()).toBe(1);
  expect((await messages(id)).map((item) => item.kind)).toEqual(["export_day"]);
  expect(await messages(draft)).toHaveLength(0);
  expect(await messages(withoutEnd)).toHaveLength(0);
  now++;
  expect(await api.retentionDue({ limit: 5 })).toEqual({
    items: [{ event_id: id, ends_at: iso(end) }],
    next_cursor: null,
  });
});

it("改其他字段不重发，结束时间改回原值也不恢复旧提醒", async () => {
  const id = await makeEvent();
  now = end - day;
  await send();
  const [first] = await messages(id);
  await server.service.update(owner, id, { title: "纸桥工坊" });
  expect(await send()).toBe(0);
  await server.service.update(owner, id, { ends_at: iso(end + day) });
  expect(await available(first!)).toBe(false);
  await server.service.update(owner, id, { ends_at: iso(end) });
  expect(await available(first!)).toBe(false);
  expect(await send()).toBe(1);
  const [old, current] = await messages(id);
  expect(current!.version).toBeGreaterThan(old!.version);
  expect(await available(current!)).toBe(true);
  expect(await available(old!)).toBe(false);
});

it("主办方提前结束后按新时间清理，清理边界后禁止再改结束时间", async () => {
  const id = await makeEvent();
  now = end - day / 4;
  await send();
  const [initial] = await messages(id);
  await server.service.endNow(owner, id);
  const actual = now;
  expect(await available(initial!)).toBe(false);
  now = actual + 30 * day - 1;
  expect(await api.retentionDue({ limit: 1 })).toEqual({ items: [], next_cursor: null });
  now++;
  const due = { items: [{ event_id: id, ends_at: iso(actual) }], next_cursor: null };
  expect(await api.retentionDue({ limit: 1 })).toEqual(due);
  await expect(server.service.update(owner, id, { ends_at: iso(now + day) })).rejects.toMatchObject(
    { code: "conflict" },
  );
  expect(await api.retentionDue({ limit: 1 })).toEqual(due);
});

it("按真实结束时刻和本场编号分页，跨时区、重复请求都不漏不重，只返回清理所需信息", async () => {
  const ids = [await makeEvent(), await makeEvent(), await makeEvent()].sort();
  const id = ids[0]!;
  const { info } = await server.service.get(owner, id);
  const offset = iso(end + 8 * 3600000).replace("Z", "+08:00");
  await db
    .update(events)
    .set({ info: { ...info, ends_at: offset } })
    .where(eq(events.id, id));
  now = end + 30 * day - 1;
  expect((await api.retentionDue({ limit: 2 })).items).toHaveLength(0);
  now++;
  const page = await api.retentionDue({ limit: 2 });
  expect(page.next_cursor).toBe(ids[1]);
  expect(page).toEqual(await api.retentionDue({ limit: 2 }));
  const last = await api.retentionDue({ cursor: page.next_cursor!, limit: 2 });
  expect(last.next_cursor).toBeNull();
  expect([...page.items, ...last.items]).toEqual(
    ids.map((event_id) => ({ event_id, ends_at: iso(end) })),
  );
  for (const input of [
    { limit: 0 },
    { limit: 101 },
    { limit: 1, cursor: "invalid" },
    { limit: 1, user_id: owner },
  ]) {
    expect(EVENT_INTERNAL.retentionDue.input.safeParse(input).success).toBe(false);
  }
});

it("暂存通知失败时活动的提醒进度一起回滚，恢复后只补一次", async () => {
  const id = await makeEvent();
  now = end - day;
  await memory.pg.exec(
    "alter table shared.outbox add constraint retention_offline check (topic <> 'notification.requested') not valid",
  );
  try {
    await expect(send()).rejects.toThrow();
  } finally {
    await memory.pg.exec("alter table shared.outbox drop constraint retention_offline");
  }
  expect(await messages(id)).toHaveLength(0);
  expect(await send()).toBe(1);
  expect(await send()).toBe(0);
  expect(await messages(id)).toHaveLength(1);
});

it("同一时刻只换时区或关广场不重发，发给管理员的旧提醒在撤销管理职责后失效", async () => {
  const id = await makeEvent();
  now = end - day;
  await send();
  const [first] = await messages(id);
  const offset = iso(end + 8 * 3600000).replace("Z", "+08:00");
  await server.service.update(owner, id, {
    ends_at: offset,
    settings: { plaza: { enabled: false } },
  });
  expect(await send()).toBe(0);
  expect(await available(first!, admin)).toBe(true);
  const changed = phaseServer(db, clock, {
    membership: async ({ event_id }) => ({
      member: { event_id, state: "active", role: "member", duties: [], joined_at: null },
    }),
  });
  const { event_id, kind, target_id, version } = first!;
  expect(
    await changed.plaza.notificationAvailable({
      event_id,
      kind,
      target_id,
      version,
      user_id: admin,
    }),
  ).toBe(false);
});
