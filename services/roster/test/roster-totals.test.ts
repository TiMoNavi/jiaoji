import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { roleStatements, SERVICE_ROLES } from "@jiaoji/db/roles";
import { createTestDb } from "@jiaoji/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { entries, rosterTotals } from "../src/db";
import { createRosterApi, eraseRosterUser, removeEventRoster } from "../src/public";
import type { Transaction } from "../src/service/types";
import { claimEmail, enrollmentFixture, now, sheetRow, upload } from "./fixtures/enrollment";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
  for (const statement of roleStatements) await memory.pg.exec(statement);
  await memory.pg.exec("SET ROLE jiaoji_roster");
}, 60_000);
afterAll(async () => memory?.pg.close());

const expiry = 30 * 86_400_000;
const claimed = { total: 2, claimed: 1 };
const empty = { total: 0, claimed: 0 };

async function example() {
  const fixture = enrollmentFixture(db);
  const { event, service, importRows, advance, events, signups, clock } = fixture;
  const user = randomUUID();
  const eventId = event.id;
  const source = { events, signups, clock };
  const api = createRosterApi(db, source);
  const request = { event_id: eventId, ends_at: now, summary_complete: true } as const;
  const cleanup = () => api.cleanup(request);
  const summary = () => api.summary({ event_id: eventId });
  const stored = () => db.select().from(rosterTotals).where(eq(rosterTotals.eventId, eventId));
  const details = () => db.select().from(entries).where(eq(entries.eventId, eventId));
  await importRows(upload(["email"], true, sheetRow + "\n虚构苏,su@example.invalid,S002,"));
  await service.claim(user, claimEmail);
  event.ends_at = now;
  advance(expiry);
  return { ...fixture, user, eventId, source, request, cleanup, summary, stored, details };
}

it("用名单角色读写，只保留本场编号和两个总数，其他业务角色不能直读", async () => {
  const sample = await example();
  const columns = await memory.pg.query<{ column_name: string }>(
    "SELECT column_name FROM information_schema.columns WHERE table_schema='roster' AND table_name='roster_totals' ORDER BY ordinal_position",
  );
  expect(columns.rows.map((row) => row.column_name)).toEqual(["event_id", "total", "claimed"]);
  for (const { role, schema } of SERVICE_ROLES) {
    const access = await memory.pg.query(
      "SELECT current_user AS actor, has_table_privilege($1::name, 'roster.roster_totals', 'SELECT') AS allowed",
      [role],
    );
    expect(access.rows).toEqual([{ actor: "jiaoji_roster", allowed: schema === "roster" }]);
  }
  expect(await sample.summary()).toEqual(claimed);
  expect(await sample.stored()).toEqual([]);
  await sample.cleanup();
  expect(await sample.details()).toEqual([]);
  expect(await sample.stored()).toEqual([{ eventId: sample.eventId, ...claimed }]);
  expect(await sample.summary()).toEqual(claimed);
  await expect(sample.overview()).rejects.toMatchObject({ code: "gone" });
  await expect(sample.service.mine(sample.user, sample.eventId)).rejects.toMatchObject({
    code: "gone",
  });
});

it("清理与读取并行不出现归零或加倍，重复清理和本人注销不修改已冻结数字", async () => {
  const sample = await example();
  const { summary, cleanup, user } = sample;
  const outcomes = await Promise.all([summary(), cleanup(), summary(), cleanup(), summary()]);
  expect(outcomes).toEqual([claimed, { cleaned: true }, claimed, { cleaned: true }, claimed]);
  await eraseRosterUser(db, user);
  await eraseRosterUser(db, user);
  await cleanup();
  expect(await sample.stored()).toHaveLength(1);
  expect(await summary()).toEqual(claimed);
});

it("注销早于清理只扣本人的已认领行，删场后清除对应总数，不影响其他场次", async () => {
  const first = await example();
  const second = await example();
  await eraseRosterUser(db, first.user);
  expect(await first.summary()).toEqual({ total: 1, claimed: 0 });
  await Promise.all([first.cleanup(), second.cleanup()]);
  expect(await first.summary()).toEqual({ total: 1, claimed: 0 });
  await removeEventRoster(db, first.eventId);
  await removeEventRoster(db, first.eventId);
  expect(await first.stored()).toEqual([]);
  expect(await first.summary()).toEqual(empty);
  expect(await second.summary()).toEqual(claimed);
});

function interrupted() {
  return new Proxy(db, {
    get(target, key) {
      if (key !== "transaction") return Reflect.get(target, key);
      return (operation: (tx: Transaction) => Promise<unknown>) =>
        target.transaction(async (tx) => {
          await operation(tx);
          throw new Error("模拟提交中断");
        });
    },
  });
}

it("提交前中断同时回滚总数和明细，恢复后可再按原数据清理", async () => {
  const sample = await example();
  const api = createRosterApi(interrupted(), sample.source);
  await expect(api.cleanup(sample.request)).rejects.toThrow("模拟提交中断");
  expect(await sample.stored()).toEqual([]);
  expect(await sample.details()).toHaveLength(2);
  expect(await sample.summary()).toEqual(claimed);
  await sample.cleanup();
  expect(await sample.summary()).toEqual(claimed);
  expect(await sample.details()).toEqual([]);
});

it("没有名单的场次始终返回两个零，迟到的空清理无权重建记录", async () => {
  const sample = await example();
  await removeEventRoster(db, sample.eventId);
  expect(await sample.summary()).toEqual(empty);
  await sample.cleanup();
  expect(await sample.summary()).toEqual(empty);
  expect(await sample.stored()).toEqual([]);
});
