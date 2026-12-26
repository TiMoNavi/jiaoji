import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { ROSTER_MAX_BYTES, ROSTER_MAX_ROWS } from "@jiaoji/schema";
import { afterAll, beforeAll, expect, it } from "vitest";
import { decode } from "../src/service/columns";
import { readSheet } from "../src/sheet";
import { claimStudent, enrollmentFixture, host, upload, visitor } from "./fixtures/enrollment";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60000);
afterAll(async () => memory?.pg.close());

it("每次最多 2000 行、5 MB，边界值可读，超限明确拒绝", () => {
  const input = (n: number) => Buffer.from("姓名\n" + "虚构甲\n".repeat(n));
  expect(readSheet("sample.csv", input(ROSTER_MAX_ROWS)).rows).toHaveLength(2000);
  expect(() => readSheet("sample.csv", input(ROSTER_MAX_ROWS + 1))).toThrow("2000");
  const contents = (n: number) => Buffer.alloc(n, 32).toString("base64");
  expect(decode(contents(ROSTER_MAX_BYTES))).toHaveLength(5 * 1024 * 1024);
  expect(() => decode(contents(ROSTER_MAX_BYTES + 1))).toThrow("5 MB");
});

it("同名表头、无表头的数据列、不存在的映射、两列映射到同一个字段都不可静默覆盖", async () => {
  const { importRows, overview } = enrollmentFixture(db);
  const base = upload();
  const invalid = [
    {
      ...base,
      content: Buffer.from("name,name,email\n甲,乙,foo@example.invalid").toString("base64"),
    },
    { ...base, content: Buffer.from("name,email\n甲,foo@example.invalid,123").toString("base64") },
    { ...base, mapping: { ...base.mapping, ghost: "offer" as const } },
    { ...base, mapping: { ...base.mapping, duty: "student_id" as const } },
  ];
  for (const sample of invalid)
    await expect(importRows(sample)).rejects.toMatchObject({ code: "validation_failed" });
  expect((await overview()).total).toBe(0);
});

it("重复核验字段不能把资料发给第一个撞上的人，保留其它有效行", async () => {
  const { importRows, overview } = enrollmentFixture(db);
  const rows = [
    "虚构甲,same@example.invalid,S100,",
    "虚构乙,same@example.invalid,S101,",
    "虚构丙,third@example.invalid,S102,",
    "虚构丁,last@example.invalid,S102,",
    "虚构戊,unique@example.invalid,S103,",
  ];
  const result = await importRows(upload(["email", "student"], true, rows.join("\n")));
  expect(result.added).toBe(1);
  expect(result.issues.map((issue) => issue.row)).toEqual([2, 3, 4, 5]);
  expect((await overview()).entries.map((entry) => entry.name)).toEqual(["虚构戊"]);
});

it("分次导入也不能将同一邮箱分给两个学号，再次更新同一行仍然可用", async () => {
  const { importRows, overview } = enrollmentFixture(db);
  await importRows();
  await expect(
    importRows(upload(["email"], true, "虚构丁,lin@example.invalid,other,")),
  ).rejects.toMatchObject({ code: "conflict" });
  expect((await importRows()).updated).toBe(1);
  expect((await overview()).total).toBe(1);
});

it("科学计数法、超过字段上限的学号、越权职责仅报错，不截断成别人的核验标识", async () => {
  const { importRows } = enrollmentFixture(db);
  const rows = ["虚构甲,,1.2E10,", "虚构乙,," + "1".repeat(41) + ",", "虚构丙,,S111,管理员"];
  const result = await importRows(upload(["student_code"], true, rows.join("\n")));
  expect(result.added).toBe(0);
  expect(result.issues).toHaveLength(3);
});

it("2000 人名单可以完整导入和重新导入，不能只接受预览或静默丢行", async () => {
  const { importRows, overview } = enrollmentFixture(db);
  const rows = Array.from(
    { length: ROSTER_MAX_ROWS },
    (_, index) => `虚构${index},,U${index},`,
  ).join("\n");
  const input = upload(["student"], false, rows);
  expect(await importRows(input)).toEqual({ added: 2000, updated: 0, skipped: 0, issues: [] });
  expect((await overview()).total).toBe(2000);
  expect(await importRows(input)).toEqual({ added: 0, updated: 2000, skipped: 0, issues: [] });
}, 60_000);

it("同学号更换了核验信息，旧凭据和原申请均不能接触更新后的资料", async () => {
  const { importRows, service, event, overview, admit } = enrollmentFixture(db);
  const input = upload(["student", "link", "student_code"]);
  await importRows(input);
  const issue = async (kind: "link" | "code") =>
    (await service.credentials(host, event.id, kind)).items[0]!.secret;
  const link = await issue("link");
  const code = await issue("code");
  await service.claim(visitor, claimStudent);
  const pending = async () => (await overview()).entries[0]!.applications[0]?.id;
  const original = await pending();
  expect(original).toBeDefined();
  await importRows(input);
  expect(await pending()).toBe(original);
  await importRows(upload(input.methods, true, "虚构新,new@example.invalid,S001,"));
  expect(await pending()).toBeUndefined();
  await expect(service.approve(host, event.id, original!)).rejects.toMatchObject({
    code: "conflict",
  });
  const claim = (method: "link" | "student_code", secret: string) =>
    service.claim(visitor, { ...claimStudent, method, secret });
  for (const result of [await claim("link", link), await claim("student_code", code)]) {
    expect(result).toMatchObject({ state: "not_found", prefill: null, admitted: false });
  }
  expect(admit).not.toHaveBeenCalled();
  expect(await claim("link", await issue("link"))).toMatchObject({
    state: "claimed",
    prefill: { name: "虚构新" },
  });
});

it("已认领时，同学号的新姓名、联系方式和职责不会改掉原来的归属和资料", async () => {
  const { importRows, service, event, overview } = enrollmentFixture(db);
  await importRows(upload(["student"], false));
  await service.claim(visitor, claimStudent);
  const pending = (await overview()).entries[0]!.applications[0]!;
  await service.approve(host, event.id, pending.id);
  const original = await overview();
  const replacement = upload(["student"], false, "虚构新,new@example.invalid,S001,工作人员");
  expect(await importRows(replacement)).toMatchObject({ added: 0, updated: 0, skipped: 1 });
  expect(await overview()).toEqual(original);
  expect(await service.mine(visitor, event.id)).toMatchObject({
    state: "claimed",
    prefill: { name: "虚构林" },
  });
});
