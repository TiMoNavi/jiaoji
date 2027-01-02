import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import {
  ROSTER_INTERNAL,
  type InternalApi,
  type SIGNUP_INTERNAL,
  type RosterImport,
} from "@jiaoji/schema";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import {
  accessLog,
  entries,
  claimReservations,
  rosters,
  studentApplications,
  registrationClearances,
  registrationChecks,
  registrationForms,
  registrationAnswers,
} from "../src/db";
import { createRosterApi, eraseRosterUser } from "../src/public";
import {
  claimEmail,
  claimStudent,
  enrollmentFixture,
  host,
  now,
  second,
  visitor,
} from "./fixtures/enrollment";
import { answers, form, manager, submission } from "./fixtures/registration-form";
import { fixture } from "./fixtures/registration-form-api";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60000);
afterAll(async () => memory?.pg.close());
const expiry = 30 * 86400_000;

function classFile(name = "体验一班"): RosterImport {
  const content =
    "姓名,邮箱,专业,班级,学号\n虚构林,lin@example.invalid,园林," +
    name +
    ",S001\n虚构绮,qi@example.invalid,数学,体验二班,S002";
  return {
    filename: "虚构.csv",
    content: Buffer.from(content).toString("base64"),
    informed: true,
    methods: ["email", "student", "link"],
    mapping: { 姓名: "name", 邮箱: "email", 专业: "major", 班级: "class_name", 学号: "student_id" },
  };
}

function scenario() {
  const setup = enrollmentFixture(db);
  const { event, events, signups, clock } = setup;
  const admission = randomUUID();
  const members = [
    { id: visitor, admission_id: admission, role: "member" as const },
    { id: second, admission_id: randomUUID(), role: "member" as const },
  ];
  const roster = vi.fn<InternalApi<typeof SIGNUP_INTERNAL>["roster"]>(async () => ({ members }));
  const directory = { ...signups, roster };
  const api = createRosterApi(db, { events, signups: directory, clock });
  const request = { event_id: event.id, user_id: host };
  const cleanup = { event_id: event.id, ends_at: now, summary_complete: true } as const;
  const report = () => api.reconciliation(request);
  return {
    ...setup,
    signups: directory,
    api,
    admission,
    roster,
    members,
    request,
    report,
    cleanup,
  };
}

async function withSheets(eventId: string) {
  for (const version of [1, 2]) {
    await db
      .insert(registrationForms)
      .values({ eventId, version, enabled: true, questions: form.questions });
    await db.insert(registrationAnswers).values([
      { eventId, userId: visitor, version, answers, submissionId: randomUUID() },
      { eventId, userId: second, version, answers },
    ]);
  }
}

async function sample() {
  const test = scenario();
  await test.importRows(classFile());
  const result = await test.service.claim(visitor, claimEmail);
  await test.service.claim(second, { ...claimStudent, student_id: "S002" });
  await test.service.claim(randomUUID(), { ...claimStudent, student_id: "NONE" });
  await withSheets(test.event.id);
  return { ...test, result };
}

it("班级独立识别，更新未认领行，不作为专业或预填资料流入画像", async () => {
  const { service, event, importRows } = scenario();
  const upload = classFile();
  const preview = await service.preview(host, event.id, upload.filename, upload.content);
  expect(preview.suggested).toMatchObject({ 班级: "class_name", 专业: "major" });
  expect((await importRows(upload)).added).toBe(2);
  expect((await importRows(classFile("体验三班"))).updated).toBe(2);
  const claim = await service.claim(visitor, claimEmail);
  expect(claim.prefill?.role).toBe("园林");
  expect(JSON.stringify(claim)).not.toContain("体验三班");
  expect((await importRows(classFile("体验四班"))).skipped).toBe(1);
  const rows = await db.select().from(entries).where(eq(entries.claimedBy, visitor));
  expect(rows.find((row) => row.eventId === event.id)?.className).toBe("体验三班");
});

it("对账只有已认领的班级和交过答卷的当次入场编号，无电话、姓名、学号、答卷、待认领或全局账号", async () => {
  const { report, admission, roster, event, members } = await sample();
  const result = await report();
  expect(result).toEqual({
    classes: [{ admission_id: admission, class_name: "体验一班" }],
    submitted: [admission],
    form_enabled: true,
  });
  expect(ROSTER_INTERNAL.reconciliation.output.parse(result)).toEqual(result);
  expect(roster).toHaveBeenCalledWith({ event_id: event.id });
  const logs = await db.select().from(accessLog).where(eq(accessLog.eventId, event.id));
  expect(logs.some((row) => row.actorId === host && row.action === "export_reconciliation")).toBe(
    true,
  );
  members.shift();
  expect(await report()).toEqual({ classes: [], submitted: [], form_enabled: true });
  members.push({ id: visitor, role: "member", admission_id: randomUUID() });
  expect((await report()).classes[0]?.admission_id).toBe(members.at(-1)!.admission_id);
});

it("不能从历史 role 猜班级，无当次入场依据不补齐，撤销授权立即拒绝", async () => {
  const { api, signups, report, event, request, roster, service, importRows } = scenario();
  await importRows();
  await service.claim(visitor, claimEmail);
  expect(await report()).toEqual({ classes: [], submitted: [], form_enabled: false });
  await withSheets(event.id);
  roster.mockResolvedValueOnce({ members: [{ id: visitor, role: "member" }] });
  expect(await report()).toEqual({ classes: [], submitted: [], form_enabled: true });
  await expect(api.reconciliation({ ...request, user_id: visitor })).rejects.toMatchObject({
    code: "forbidden",
  });
  vi.spyOn(signups, "standing").mockResolvedValue({ standing: null });
  await expect(report()).rejects.toMatchObject({ code: "not_found" });
  await expect(createRosterApi(db).reconciliation(request)).rejects.toMatchObject({
    code: "unavailable",
  });
});

it("独立班级列不收联系方式、控制字符、超长或表格公式", async () => {
  const { importRows } = scenario();
  await expect(
    importRows({ ...classFile(), mapping: { 姓名: "name", 邮箱: "email", 班级: "major" } }),
  ).rejects.toMatchObject({ code: "validation_failed" });
  for (const value of [
    "other@example.invalid",
    "18000000000",
    "wx\u200d123",
    "=1+2",
    "＝1＋2",
    "Ａ".repeat(81),
  ]) {
    const result = await importRows(classFile(value));
    expect(result.issues).toEqual([{ row: 2, message: expect.stringContaining("班级") }]);
  }
});

it("结束满 30 天拒绝读写，旧定时任务不能先清理，也不能下发核验凭证", async () => {
  const { overview, service, event, report, api, advance, cleanup, importRows, result } =
    await sample();
  event.ends_at = now;
  advance(expiry - 1);
  expect((await overview()).claimed).toBe(1);
  expect((await report()).submitted).toHaveLength(1);
  await expect(api.cleanup(cleanup)).rejects.toMatchObject({ code: "conflict" });
  advance(1);
  await service.sweep();
  const expired = { code: "gone" };
  await expect(overview()).rejects.toMatchObject(expired);
  await expect(service.mine(visitor, event.id)).rejects.toMatchObject(expired);
  await expect(service.confirm(visitor, event.id, result.prefill!)).rejects.toMatchObject(expired);
  await expect(service.credentials(host, event.id, "link")).rejects.toMatchObject(expired);
  await expect(importRows()).rejects.toMatchObject(expired);
  await expect(report()).rejects.toMatchObject(expired);
  expect(await api.summary({ event_id: event.id })).toEqual({ total: 2, claimed: 1 });
  expect(
    await db.select().from(studentApplications).where(eq(studentApplications.eventId, event.id)),
  ).toHaveLength(2);
});

it("管理者读取报名历史同样受 30 天限制，答案未清也不再开放", async () => {
  const { edit, request, event } = fixture(db);
  expect((await edit()).status).toBe(200);
  expect((await request("POST", "/mine/submit", { body: submission })).status).toBe(200);
  const get = () => request("GET", "/answers?version=1", { user: manager.user_id });
  event.ends_at = new Date(Date.parse(now) - expiry + 1).toISOString();
  expect((await get()).status).toBe(200);
  event.ends_at = new Date(Date.parse(now) - expiry).toISOString();
  expect((await get()).status).toBe(410);
  expect((await request("GET", "/mine")).status).toBe(410);
  expect(
    await db.select().from(registrationAnswers).where(eq(registrationAnswers.eventId, event.id)),
  ).toHaveLength(1);
});

it("汇总未确认、错场、未发布、尚未结束、日期无效或变更都不得清理", async () => {
  const { api, event, advance, cleanup } = await sample();
  advance(expiry);
  const unchecked = { ...cleanup, summary_complete: false };
  expect(ROSTER_INTERNAL.cleanup.input.safeParse(unchecked).success).toBe(false);
  await expect(api.cleanup(cleanup)).rejects.toMatchObject({ code: "conflict" });
  event.ends_at = now;
  await expect(api.cleanup(unchecked as typeof cleanup)).rejects.toMatchObject({
    code: "conflict",
  });
  await expect(api.cleanup({ ...cleanup, event_id: randomUUID() })).rejects.toMatchObject({
    code: "not_found",
  });
  event.status = "draft";
  await expect(api.cleanup(cleanup)).rejects.toMatchObject({ code: "conflict" });
  event.status = "published";
  for (const ends_at of [
    "invalid",
    new Date(Date.parse(now) - 1000).toISOString(),
    new Date(Date.parse(now) + expiry + 1).toISOString(),
  ]) {
    event.ends_at = ends_at;
    await expect(api.cleanup(cleanup)).rejects.toMatchObject({ code: "conflict" });
  }
  await expect(createRosterApi(db).cleanup(cleanup)).rejects.toMatchObject({ code: "unavailable" });
  expect(await api.summary({ event_id: event.id })).toEqual({ total: 2, claimed: 1 });
});

async function pendingProofs(eventId: string) {
  const [row] = await db.select().from(entries).where(eq(entries.eventId, eventId));
  await db
    .insert(claimReservations)
    .values({ entryId: row!.id, eventId, userId: second, expiresAt: new Date(now) });
  await db
    .insert(registrationClearances)
    .values({ entryId: row!.id, eventId, userId: second, method: "email" });
  await db
    .insert(registrationChecks)
    .values({ token: randomUUID(), eventId, until: new Date(now) });
}

it("到期后只清本场已认领和未认领名单、核验、草稿、历版答卷与日志，重试无害，题版可复制", async () => {
  const { event, advance, cleanup, api } = await sample();
  const other = await sample();
  await pendingProofs(event.id);
  await pendingProofs(other.event.id);
  event.ends_at = now;
  advance(expiry);
  for (let attempt = 0; attempt < 2; attempt++)
    expect(await api.cleanup(cleanup)).toEqual({ cleaned: true });
  for (const table of [
    entries,
    rosters,
    registrationAnswers,
    registrationChecks,
    registrationClearances,
    claimReservations,
    studentApplications,
    accessLog,
  ]) {
    const rows = await db.select({ eventId: table.eventId }).from(table);
    expect(rows.some((row) => row.eventId === event.id)).toBe(false);
    expect(rows.some((row) => row.eventId === other.event.id)).toBe(true);
  }
  const preserved = await db
    .select()
    .from(registrationForms)
    .where(eq(registrationForms.eventId, event.id));
  expect(preserved).toHaveLength(2);
  await eraseRosterUser(db, visitor);
  await eraseRosterUser(db, visitor);
  const otherSheets = await db
    .select()
    .from(registrationAnswers)
    .where(eq(registrationAnswers.eventId, other.event.id));
  expect(otherSheets.map((row) => row.userId)).toEqual([second, second]);
});

it("导出过程中撤掉管理权或到达截止时间，不返回对账内容", async () => {
  const { event, signups, roster, members, report, advance } = await sample();
  const standing = vi.spyOn(signups, "standing");
  roster.mockImplementationOnce(async () => {
    standing.mockResolvedValueOnce({
      standing: { role: "member", participant: true, onsite: true },
    });
    return { members };
  });
  await expect(report()).rejects.toMatchObject({ code: "forbidden" });
  event.ends_at = now;
  advance(expiry - 1);
  roster.mockImplementationOnce(async () => {
    advance(1);
    return { members };
  });
  await expect(report()).rejects.toMatchObject({ code: "gone" });
  const rows = await db.select().from(accessLog).where(eq(accessLog.eventId, event.id));
  expect(rows.some((row) => row.action === "export_reconciliation")).toBe(false);
});

it("错把账号当成本场编号或重用入场编号时，不给错误关联", async () => {
  const { report, roster, admission } = await sample();
  roster.mockResolvedValueOnce({
    members: [{ id: visitor, role: "member", admission_id: visitor }],
  });
  await expect(report()).rejects.toMatchObject({ code: "conflict" });
  roster.mockResolvedValueOnce({
    members: [
      { id: visitor, role: "member", admission_id: admission },
      { id: second, role: "member", admission_id: admission },
    ],
  });
  await expect(report()).rejects.toMatchObject({ code: "conflict" });
});

it("活动时间暂时不可查时，不清理、不泄露旧内容，恢复后可重试", async () => {
  const { event, events, advance, cleanup, api, overview } = await sample();
  event.ends_at = now;
  advance(expiry);
  const brief = vi.spyOn(events, "brief").mockRejectedValue(new Error("虚构活动服务暂停"));
  await expect(api.cleanup(cleanup)).rejects.toMatchObject({ code: "unavailable" });
  await expect(overview()).rejects.toMatchObject({ code: "unavailable" });
  expect(await api.summary({ event_id: event.id })).toEqual({ total: 2, claimed: 1 });
  brief.mockRestore();
  expect(await api.cleanup(cleanup)).toEqual({ cleaned: true });
  expect(await db.select().from(entries).where(eq(entries.eventId, event.id))).toHaveLength(0);
  expect(await api.summary({ event_id: event.id })).toEqual({ total: 2, claimed: 1 });
});

it("题目停用后仍能核对曾经提交的事实，不再给其他人标未提交", async () => {
  const { report, event, admission } = await sample();
  await db
    .insert(registrationForms)
    .values({ eventId: event.id, version: 3, enabled: false, questions: form.questions });
  expect(await report()).toMatchObject({ form_enabled: false, submitted: [admission] });
});
