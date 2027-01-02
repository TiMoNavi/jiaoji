import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { outbox, type Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { ContentReport, ContentReportPage, EventPost } from "@jiaoji/schema";
import { eventPostReports } from "../src/db";
import { admin, owner, peer, phaseServer } from "./fixtures/phase-app";
import { riverStudio, times } from "./fixtures/phase-samples";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(async () => memory?.pg.close());

const clock = () => new Date(times.before);
const subject = (target_id: string) => ({
  request_id: randomUUID(),
  target_id,
  target_kind: "post" as const,
  reason: "personal_data" as const,
});

async function scene(verifyAdmission = false) {
  const changes = { revoked: false, rejoined: false };
  const original = randomUUID();
  const server = phaseServer(db, clock, {
    standing: verifyAdmission
      ? async ({ event_id, user_id, verify_event }, tx) => {
          const admission_id = tx && changes.rejoined ? randomUUID() : original;
          const role =
            user_id === admin || user_id === owner ? ("organizer" as const) : ("member" as const);
          const event = verify_event ? { id: event_id, ended: false, admission_id } : undefined;
          return { standing: { role, onsite: false, participant: true, event } };
        }
      : undefined,
    membership: async ({ event_id, user_id }, tx) => ({
      member: {
        event_id,
        role: user_id === owner ? "organizer" : "member",
        state: "active",
        duties: user_id === admin && !(tx && changes.revoked) ? ["admin"] : [],
        joined_at: !verifyAdmission && tx && changes.rejoined ? clock().toISOString() : null,
      },
    }),
  });
  const { id } = await server.service.create(owner, riverStudio);
  await server.service.publish(owner, id);
  const post = await server.call(owner, "POST", id + "/posts", {
    kind: "post",
    body: "虚构的纸桥主题",
    image_ids: [],
  });
  const input = subject(EventPost.parse(await post.json()).id);
  const call = (who: string, path: string, body?: unknown) =>
    server.call(who, body ? "POST" : "GET", id + "/content-reports" + path, body);
  return { id, call, input, changes };
}

async function signals(id: string) {
  const rows = await db
    .select()
    .from(outbox)
    .where(and(eq(outbox.topic, "event.reports.changed"), eq(outbox.key, id)));
  return rows.map((row) => row.payload);
}

it.each(["keep", "hide"])(
  "广场提交和 %s 各写一条只含场次的刷新事件，重试不重复",
  async (action) => {
    const { id, call, input } = await scene();
    const first = ContentReport.parse(await (await call(peer, "", input)).json());
    expect((await call(peer, "", input)).status).toBe(201);
    expect(await signals(id)).toEqual([{ event_id: id }]);
    const decide = { decision: action, request_id: randomUUID(), version: first.version };
    const path = "/" + first.id + "/decision";
    expect((await call(admin, path, decide)).status).toBe(200);
    expect((await call(admin, path, decide)).status).toBe(200);
    expect(await signals(id)).toEqual([{ event_id: id }, { event_id: id }]);
  },
);

it.each([true, false])(
  "等待场次锁时重新入场或失去管理权限，旧请求不会改动举报（核对编号 %s）",
  async (verifyAdmission) => {
    const { id, call, input, changes } = await scene(verifyAdmission);
    changes.rejoined = true;
    expect((await call(peer, "", input)).status).toBe(403);
    expect(await signals(id)).toEqual([]);
    changes.rejoined = false;
    const first = ContentReport.parse(await (await call(peer, "", input)).json());
    const decide = { decision: "hide", request_id: randomUUID(), version: 1 };
    changes.rejoined = true;
    expect((await call(admin, "/" + first.id + "/decision", decide)).status).toBe(403);
    changes.rejoined = false;
    changes.revoked = true;
    expect((await call(admin, "/" + first.id + "/decision", decide)).status).toBe(403);
    expect(await signals(id)).toEqual([{ event_id: id }]);
    expect(await (await call(peer, "/" + first.id)).json()).toEqual(first);
  },
);

it("广场管理首屏不漏被 51 条已结案记录盖住的举报，个人列表保持原顺序", async () => {
  const { id, call, input } = await scene();
  const pending = ContentReport.parse(await (await call(peer, "", input)).json());
  const newer = new Date(clock().getTime() + 5000);
  await db.insert(eventPostReports).values(
    Array.from({ length: 51 }, () => ({
      eventId: id,
      reporterId: peer,
      targetId: randomUUID(),
      requestId: randomUUID(),
      reason: "advertising" as const,
      status: "kept" as const,
      version: 2,
      createdAt: newer,
      resolvedAt: newer,
    })),
  );
  const page = async (path: string) =>
    ContentReportPage.parse(await (await call(owner, path)).json());
  const first = await page("?scope=manage");
  expect(first.items[0]).toEqual(pending);
  const second = await page("?scope=manage&cursor=" + first.next_cursor);
  expect(second.next_cursor).toBeNull();
  expect(new Set([...first.items, ...second.items].map((row) => row.id)).size).toBe(52);
  const remaining = await page("?scope=manage&cursor=" + pending.id);
  expect(remaining.items).toHaveLength(50);
  expect(remaining.items.every((row) => row.status === "kept")).toBe(true);
  const mine = ContentReportPage.parse(await (await call(peer, "?scope=mine")).json());
  expect(mine.items.every((row) => row.status === "kept")).toBe(true);
});
