import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { entries } from "../src/db";
import { eraseRosterUser } from "../src/public";
import {
  claimEmail,
  enrollmentFixture,
  host,
  second,
  visitor,
  upload,
} from "./fixtures/enrollment";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
type Room = ReturnType<typeof enrollmentFixture>;
const rooms: Room[] = [];
const previous = (index: number) => rooms[index]!;
const migration = (name: string) =>
  readFileSync(new URL("../migrations/" + name + ".sql", import.meta.url), "utf8");

// 完整执行旧迁移，加入真实结构的未收尾标记，再执行一次迁移。只使用本测试进程的临时内存库。
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
  await memory.pg.exec("ALTER SCHEMA roster RENAME TO fresh_roster");
  for (const name of [
    "0000_nifty_moonstone",
    "0001_roster_admits",
    "0002_claim_reservations",
    "0003_student_applications",
    "0004_registration_forms",
    "0005_registration_checks",
    "0006_roster_class_name",
    "0007_roster_totals",
  ]) {
    await memory.pg.exec(migration(name));
  }
  for (let i = 0; i < 9; i++) {
    const room = enrollmentFixture(db);
    rooms.push(room);
    await seed(room.event.id, i);
  }
  await memory.pg.exec(migration("0008_single_transaction"));
}, 60_000);
afterAll(async () => memory?.pg.close());

async function seed(eventId: string, index: number) {
  const rowId = randomUUID();
  await memory.pg.query(
    `insert into roster.rosters (event_id,methods,created_by) values ($1,'["email","student_code"]',$2)`,
    [eventId, host],
  );
  await memory.pg.query(
    `insert into roster.entries (id,event_id,identity_key,student_id,email_digest,duties,prefill)
    values ($1,$2,'s:S001','S001','lin@example.invalid','["judge"]','{"name":"虚构林","role":"","interests":[],"skills":[],"material":""}')`,
    [rowId, eventId],
  );
  if (index === 4) {
    await memory.pg.query(
      `update roster.entries set email_digest='old@example.invalid' where id=$1`,
      [rowId],
    );
    await memory.pg.query(
      `insert into roster.entries(event_id,identity_key,email_digest,duties,prefill)
      values($1,'s:S002','lin@example.invalid','["guest"]','{"name":"虚构乙"}')`,
      [eventId],
    );
  }
  if (index === 6) return;
  await memory.pg.query(
    `insert into roster.claim_reservations(entry_id,event_id,user_id,expires_at) values($1,$2,$3,'2027-01-01')`,
    [rowId, index === 7 ? randomUUID() : eventId, index === 5 ? second : visitor],
  );
}

async function markers(room: Room) {
  const rows = await db
    .select({ user: entries.legacyAdmissionUserId })
    .from(entries)
    .where(eq(entries.eventId, room.event.id));
  return rows.flatMap((row) => (row.user ? [row.user] : []));
}

it("旧请求入场成功但回执丢失，完成核验只补归属，不恢复已撤掉的职责", async () => {
  const room = previous(0);
  const { states, admit, service, event, overview } = room;
  states.set(visitor, "active");
  expect(await markers(room)).toEqual([visitor]);
  expect(JSON.stringify(await overview())).not.toContain(visitor);
  expect(await service.mine(visitor, event.id)).toEqual({ state: null, prefill: null });
  const result = await service.claim(visitor, claimEmail);
  expect(result).toMatchObject({ state: "claimed", admitted: true, prefill: { name: "虚构林" } });
  expect(JSON.stringify(result)).not.toContain(visitor);
  expect((await service.claim(visitor, claimEmail)).admitted).toBe(true);
  expect(admit).not.toHaveBeenCalled();
  expect(await markers(room)).toEqual([]);
});

it("发新核验码不等于换人，原用户仍不重发职责", async () => {
  const room = previous(1);
  room.states.set(visitor, "active");
  const { items } = await room.service.credentials(host, room.event.id, "code");
  expect(await markers(room)).toEqual([visitor]);
  expect(JSON.stringify(items)).not.toContain(visitor);
  const claim = {
    invite_code: claimEmail.invite_code,
    method: "student_code" as const,
    student_id: "S001",
    secret: items[0]!.secret,
  };
  expect((await room.service.claim(visitor, claim)).admitted).toBe(true);
  expect(room.admit).not.toHaveBeenCalled();
  expect(await markers(room)).toEqual([]);
});

it("旧请求没有实际入场仍按本次核验发职责，换行不继承原行的处理状态", async () => {
  const room = previous(2);
  await room.service.claim(visitor, claimEmail);
  expect(room.admit.mock.calls[0]![0].duties).toEqual(["judge"]);
  expect(await markers(room)).toEqual([]);
  const moved = previous(4);
  moved.states.set(visitor, "active");
  await moved.service.claim(visitor, claimEmail);
  expect(moved.admit.mock.calls[0]![0].duties).toEqual(["guest"]);
  expect(await markers(moved)).toEqual([]);
});

it("导入同学号的新人清掉旧标记，注销清掉本人仍未完成的核验", async () => {
  const room = previous(3);
  await room.importRows(upload(["email"], true, "虚构新人,new@example.invalid,S001,嘉宾"));
  expect(await markers(room)).toEqual([]);
  expect((await room.service.claim(visitor, claimEmail)).state).toBe("not_found");
  const erased = previous(5);
  expect(await markers(erased)).toEqual([second]);
  await eraseRosterUser(db, second);
  expect(await markers(erased)).toEqual([]);
});

it("仅有入场记录或旧申请属于别场的，第一次核验仍正常发职责", async () => {
  for (const room of [previous(6), previous(7)]) {
    expect(await markers(room)).toEqual([]);
    room.states.set(visitor, "active");
    await room.service.claim(visitor, claimEmail);
    expect(room.admit.mock.calls[0]![0].duties).toEqual(["judge"]);
    expect(await markers(room)).toEqual([]);
  }
});

it("同场同一行由另一账号完成邮箱核验，不能套用旧账号的处理状态", async () => {
  const room = previous(8);
  room.states.set(second, "active");
  expect(await markers(room)).toEqual([visitor]);
  expect((await room.service.claim(second, claimEmail)).admitted).toBe(true);
  expect(room.admit.mock.calls[0]![0]).toMatchObject({ user_id: second, duties: ["judge"] });
  expect(await markers(room)).toEqual([]);
  expect(await room.peer.mine(visitor, room.event.id)).toEqual({ state: null, prefill: null });
});
