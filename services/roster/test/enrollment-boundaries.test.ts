import { readFile } from "node:fs/promises";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { AppError } from "@jiaoji/server";
import { afterAll, beforeAll, expect, it } from "vitest";
import {
  claimEmail,
  claimStudent,
  enrollmentFixture,
  host,
  visitor,
  upload,
} from "./fixtures/enrollment";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60000);
afterAll(async () => memory?.pg.close());

async function seedPriorClaims() {
  await memory.pg.exec(`
   INSERT INTO roster_upgrade_test.entries(event_id,identity_key,status,claimed_by,claimed_at,prefill)
   SELECT event_id, value, value,
      CASE WHEN value='awaiting' THEN '1aa2aaa1-0000-4000-8000-111111111111'::uuid ELSE gen_random_uuid() END,
      '2027-01-01T01:02:03Z','{}'
   FROM roster_upgrade_test.rosters CROSS JOIN (values ('awaiting'), ('claimed')) as rows(value)
 `);
}
async function verifyPriorClaims() {
  const migrated = await memory.pg.query(`
    SELECT e.status, e.claimed_by IS NULL AS released, e.claimed_at IS NULL AS cleared,
           COALESCE(a.user_id='1aa2aaa1-0000-4000-8000-111111111111',false) AS pending, a.submitted_at='2027-01-01T01:02:03Z' AS original_time
    FROM roster_upgrade_test.entries e LEFT JOIN roster_upgrade_test.student_applications a
       ON e.event_id=a.event_id AND e.id=a.entry_id ORDER BY e.identity_key`);
  expect(migrated.rows).toEqual([
    { status: "unclaimed", released: true, cleared: true, pending: true, original_time: true },
    { status: "claimed", released: false, cleared: false, pending: false, original_time: null },
  ]);
}

it("0001 前导入的名单升级后仍然直通，并保留原来的核验方式", async () => {
  // 仅隔离内存库中的模式名，执行原始四份 SQL，不受同一次测试其他名单影响。
  const migration = async (name: string) => {
    const source = await readFile(new URL("../migrations/" + name, import.meta.url), "utf8");
    await memory.pg.exec(source.replaceAll('"roster"', '"roster_upgrade_test"'));
  };
  await migration("0000_nifty_moonstone.sql");
  await memory.pg.exec(`insert into roster_upgrade_test.rosters(event_id,methods,created_by)
 values (gen_random_uuid(),'["student_code"]',gen_random_uuid())`);
  await migration("0001_roster_admits.sql");
  await migration("0002_claim_reservations.sql");
  await seedPriorClaims();
  await migration("0003_student_applications.sql");
  await verifyPriorClaims();
  expect(
    (await memory.pg.query("select * from roster_upgrade_test.claim_reservations")).rows,
  ).toEqual([]);
  const result = await memory.pg.query("select admits,methods from roster_upgrade_test.rosters");
  expect(result.rows).toEqual([{ admits: true, methods: ["student_code"] }]);
});

it("学号和码分在两行不算就绪，发新码后可用，旧码失效", async () => {
  const { event, service, enrollment, importRows, admit } = enrollmentFixture(db, "roster");
  event.status = "draft";
  await importRows(upload(["link"], true, "虚构桂,,,"));
  await service.credentials(host, event.id, "code");
  await importRows(upload(["student_code"]));
  expect((await enrollment()).ready).toBe(false);
  const issue = async () =>
    (await service.credentials(host, event.id, "code")).items.find(
      (item) => item.student_id === "S001",
    )!.secret;
  const first = await issue();
  const latest = await issue();
  expect((await enrollment()).ready).toBe(true);
  event.status = "published";
  const claim = (secret: string) =>
    service.claim(visitor, { ...claimStudent, method: "student_code", secret });
  expect(await claim(first)).toMatchObject({ state: "not_found", admitted: false, prefill: null });
  expect((await claim(latest)).admitted).toBe(true);
  expect(admit).toHaveBeenCalledExactlyOnceWith({
    event_id: event.id,
    user_id: visitor,
    duties: ["guest", "judge"],
  });
});

it("报名接口响应成功但实际还未入场，不能向参与者返回已入场", async () => {
  const { service, event, importRows, admit } = enrollmentFixture(db);
  await importRows();
  admit.mockResolvedValueOnce({});
  await expect(service.claim(visitor, claimEmail)).rejects.toMatchObject({ code: "conflict" });
  expect(await service.mine(visitor, event.id)).toEqual({ state: null, prefill: null });
});

it("同一条人工审批并发通过时只处理一次，另一份确认会提示刷新", async () => {
  const { service, event, importRows, admit, overview } = enrollmentFixture(db);
  await importRows(upload(["student"]));
  await service.claim(visitor, claimStudent);
  const entry = (await overview()).entries[0]!;
  const approve = () => service.approve(host, event.id, entry.applications[0]!.id);
  const results = await Promise.allSettled([approve(), approve()]);
  expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  expect(results.find((result) => result.status === "rejected")).toMatchObject({
    reason: { code: "conflict" },
  });
  expect(admit).toHaveBeenCalledTimes(1);
});

it("人工核对后报名失败回到原申请，同一申请可以重新确认", async () => {
  const { service, event, importRows, admit, overview } = enrollmentFixture(db);
  await importRows(upload(["student"]));
  await service.claim(visitor, claimStudent);
  const entry = (await overview()).entries[0]!;
  const approve = () => service.approve(host, event.id, entry.applications[0]!.id);
  admit.mockRejectedValueOnce(new AppError("unavailable", "报名暂时不可用"));
  await expect(approve()).rejects.toMatchObject({ code: "unavailable" });
  expect(await service.mine(visitor, event.id)).toEqual({ state: "awaiting", prefill: null });
  await approve();
  expect((await service.mine(visitor, event.id)).state).toBe("claimed");
});

function barrier() {
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { release, wait };
}

it("本次报名被拒时，并发读取或确认不能拿到短暂占用的预填", async () => {
  const { service, event, importRows, admit } = enrollmentFixture(db);
  await importRows();
  const started = barrier(),
    finish = barrier();
  admit.mockImplementationOnce(async () => {
    started.release();
    await finish.wait;
    throw new AppError("forbidden", "报名已拒绝");
  });
  const claim = expect(service.claim(visitor, claimEmail)).rejects.toMatchObject({
    code: "forbidden",
  });
  await started.wait;
  const read = service.mine(visitor, event.id);
  const write = service.confirm(visitor, event.id, {
    name: "虚构",
    role: "",
    skills: [],
    interests: [],
    material: "",
  });
  finish.release();
  const [result, confirmation] = await Promise.allSettled([read, write]);
  await claim;
  expect(result).toMatchObject({ status: "fulfilled", value: { state: null, prefill: null } });
  expect(confirmation).toMatchObject({ status: "rejected", reason: { code: "not_found" } });
});

it("300 人草稿导入、发码、重新导入仍能核验，已认领行跳过", async () => {
  const { event, service, importRows, enrollment } = enrollmentFixture(db, "roster");
  event.status = "draft";
  const rows = Array.from({ length: 300 }, (_, index) => "演示" + index + ",,S" + index + ",").join(
    "\n",
  );
  const input = upload(["student_code"], true, rows);
  expect(await importRows(input)).toMatchObject({ added: 300, updated: 0 });
  const { items } = await service.credentials(host, event.id, "code");
  expect(items.length).toBe(300);
  expect((await enrollment()).ready).toBe(true);
  event.status = "published";
  const secret = items.find((item) => item.student_id === "S299")!.secret;
  const result = await service.claim(visitor, {
    ...claimStudent,
    method: "student_code",
    student_id: "S299",
    secret,
  });
  expect(result.admitted).toBe(true);
  expect(await importRows(input)).toMatchObject({ added: 0, updated: 299, skipped: 1 });
}, 30_000);

it("创建者注销后名单直通不核发本人预填或新职责，人工审批也不放行", async () => {
  const { event, service, importRows, admit, overview } = enrollmentFixture(db, "roster");
  await importRows(upload(["student", "email"], true));
  expect((await service.claim(visitor, claimStudent)).state).toBe("awaiting");
  const [entry] = (await overview()).entries;
  const application = entry!.applications[0]!;
  Object.assign(event, { admissions_closed: true });
  const stopped = { code: "conflict", message: expect.stringContaining("停止") };
  await expect(service.claim(visitor, claimEmail)).rejects.toMatchObject(stopped);
  await expect(service.approve(host, event.id, application.id)).rejects.toMatchObject(stopped);
  expect(admit).not.toHaveBeenCalled();
  expect((await overview()).awaiting).toBe(1);
});
