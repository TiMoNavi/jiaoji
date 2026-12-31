import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { registrationAnswers, registrationForms } from "../src/db";
import { createRosterApi } from "../src/public";
import {
  claimEmail,
  claimStudent,
  enrollmentFixture,
  host,
  upload,
  visitor,
} from "./fixtures/enrollment";
import { manager, owner, submission, text, writing } from "./fixtures/registration-form";
import { change, fixture } from "./fixtures/registration-form-api";
import { copyFixture } from "./fixtures/registration-form-service";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(async () => memory?.pg.close());

const short = { ...submission, answers: [writing] };
const revision = { ...change, version: 1, questions: [{ ...text, label: "想了解什么" }] };
const changed = { ...short, version: 2, submission_id: randomUUID() };
const manage = { user: manager.user_id };
const submit = "/mine/submit";
const draft = "/mine/draft";
const noInvite = { invite: null };
const managerStanding = {
  standing: { role: "organizer" as const, participant: true, onsite: true },
};

async function withResponse(state = "waitlisted") {
  const sample = fixture(db);
  expect((await sample.edit({ ...change, questions: [text] })).status).toBe(200);
  expect((await sample.request("POST", submit, { body: short })).status).toBe(200);
  sample.states.set(owner.user_id, state);
  return sample;
}

it.each(["pending", "waitlisted"])(
  "%s 凭本人身份读原答卷并补交新版，不能改旧答案、看别人或管理，不直接放行",
  async (state) => {
    const { request, signups, states, edit } = await withResponse(state);
    const mine = () => request("GET", "/mine", noInvite);
    const original = await (await mine()).json();
    expect(original).toMatchObject({ sheet: { status: "submitted", answers: [writing] } });
    expect(original).not.toHaveProperty("correction_of");
    const body = { ...short, correction_of: short.submission_id, submission_id: randomUUID() };
    expect((await request("POST", submit, { body, ...noInvite })).status).toBe(403);
    expect((await request("GET", "/answers", noInvite)).ok).toBe(false);
    expect((await request("PUT", "", { body: revision })).ok).toBe(false);
    expect((await edit(revision)).status).toBe(200);
    expect(await (await mine()).json()).toMatchObject({ form: { version: 2 }, complete: false });
    const second = { version: 2, answers: changed.answers };
    expect((await request("PUT", draft, { body: second, ...noInvite })).status).toBe(200);
    expect(signups.recheckAfterAnswers).not.toHaveBeenCalled();
    expect((await request("POST", submit, { body: changed, ...noInvite })).status).toBe(200);
    expect(signups.recheckAfterAnswers).toHaveBeenCalledTimes(state === "waitlisted" ? 1 : 0);
    expect(await (await mine()).json()).toMatchObject({
      complete: true,
      submitted_versions: [2, 1],
    });
    expect((await request("GET", "/mine?version=1", noInvite)).status).toBe(200);
    expect(signups.admit).not.toHaveBeenCalled();
    expect(states.get(owner.user_id)).toBe(state);
  },
);

it("候补带邀请补答，仅第一次有效提交在同一事务重查，重放不重查", async () => {
  const { request, signups, event, events, edit } = await withResponse();
  expect((await edit(revision)).status).toBe(200);
  const send = (body: unknown) => request("POST", submit, { body });
  expect((await send({ ...changed, answers: [] })).ok).toBe(false);
  expect(signups.recheckAfterAnswers).not.toHaveBeenCalled();
  expect(await (await send(changed)).json()).toEqual({ replayed: false });
  const tx = events.lockedBrief.mock.calls.at(-1)?.[0];
  expect(tx).toHaveProperty("select");
  expect(signups.recheckAfterAnswers).toHaveBeenCalledWith(tx, event.id);
  expect(events.brief).toHaveBeenLastCalledWith({ event_id: event.id, admission: true });
  expect(await (await send(changed)).json()).toEqual({ replayed: true });
  expect(signups.recheckAfterAnswers).toHaveBeenCalledOnce();
  expect(signups.admit).not.toHaveBeenCalled();
});

it("候补等锁时已经入场，补答保存后不再触发候补检查", async () => {
  const { request, signups, states, events, event, edit } = await withResponse();
  expect((await edit(revision)).status).toBe(200);
  events.brief.mockImplementationOnce(async () => {
    states.set(owner.user_id, "active");
    return { event };
  });
  const result = await request("POST", submit, { body: changed, ...noInvite });
  expect(await result.json()).toEqual({ replayed: false });
  expect(signups.recheckAfterAnswers).not.toHaveBeenCalled();
});

it.each(["pending", "waitlisted"])(
  "%s 等锁时被移出或撤回，不再允许用旧身份读写",
  async (before) => {
    const { request, signups, event, edit } = await withResponse(before);
    await edit(revision);
    const membership = vi.spyOn(signups, "membership");
    const success = membership.getMockImplementation()!;
    for (const state of ["removed", "left"]) {
      const member = {
        event_id: event.id,
        state,
        role: "member" as const,
        duties: [],
        joined_at: null,
      };
      for (const [method, path] of [
        ["GET", "/mine"],
        ["POST", submit],
      ] as const) {
        membership.mockImplementationOnce(success).mockResolvedValueOnce({ member });
        const body = method === "GET" ? undefined : changed;
        expect((await request(method, path, { body, ...noInvite })).ok).toBe(false);
        expect(membership.mock.calls.at(-1)?.[1]).toHaveProperty("select");
      }
    }
  },
);

it("取得锁时已经取消，答卷、草稿、换题和管理员导出都被拦住，创建者仍能查原答卷", async () => {
  const { event, events, signups, edit, request } = await withResponse();
  const cancel = () => events.lockedBrief.mockResolvedValueOnce({ ...event, status: "cancelled" });
  cancel();
  expect((await edit(revision)).status).toBe(409);
  expect((await edit(revision)).status).toBe(200);
  cancel();
  expect((await request("PUT", draft, { body: { version: 2, answers: [writing] } })).ok).toBe(
    false,
  );
  cancel();
  expect((await request("POST", submit, { body: changed })).ok).toBe(false);
  const sheets = await db
    .select()
    .from(registrationAnswers)
    .where(eq(registrationAnswers.eventId, event.id));
  expect(sheets.map((sheet) => sheet.version)).toEqual([1]);
  event.status = "cancelled";
  const read = () => request("GET", "/answers?version=1", manage);
  expect((await request("GET", "", manage)).status).toBe(403);
  expect((await read()).status).toBe(403);
  const membership = vi.spyOn(signups, "membership").mockResolvedValue({
    member: { event_id: event.id, state: "active", role: "organizer", duties: [], joined_at: null },
  });
  expect(await (await read()).json()).toMatchObject({ items: [{ user_id: owner.user_id }] });
  expect(membership.mock.calls.at(-1)?.[1]).toHaveProperty("select");
  expect((await edit({ ...change, version: 2 })).status).toBe(409);
});

async function pendingApplication() {
  const sample = enrollmentFixture(db);
  await sample.importRows(upload(["student"]));
  await sample.service.claim(visitor, claimStudent);
  const application = (await sample.overview()).entries[0]!.applications[0]!.id;
  const { event, service, configure, importRows } = sample;
  const writes = [
    () => service.approve(host, event.id, application),
    () => service.reject(host, event.id, application),
    () => service.credentials(host, event.id, "code"),
    () => service.credentials(host, event.id, "link"),
    () => configure(false),
    () => importRows(),
    () => service.destroy(host, event.id),
  ];
  return { ...sample, writes };
}

it("活动在初查后取消，名单、凭据和学号审批均保持原样", async () => {
  const { event, events, writes, overview, admit } = await pendingApplication();
  for (const write of writes) {
    events.lockedBrief.mockResolvedValueOnce({ ...event, status: "cancelled" });
    await expect(write()).rejects.toMatchObject({ code: "conflict" });
  }
  expect(await overview()).toMatchObject({
    methods: ["student"],
    awaiting: 1,
    total: 1,
    admits: true,
  });
  expect(admit).not.toHaveBeenCalled();
});

it("取消后不再提交名单预填信息", async () => {
  const { event, service, importRows, saveOnboarding } = enrollmentFixture(db);
  await importRows();
  const claimed = await service.claim(visitor, claimEmail);
  event.status = "cancelled";
  await expect(service.confirm(visitor, event.id, claimed.prefill!)).rejects.toMatchObject({
    code: "conflict",
  });
  expect(saveOnboarding).not.toHaveBeenCalled();
});

it("复制请求等到锁时目标已取消、已发布、换场或创建者身份变化，不再写题", async () => {
  const source = await withResponse();
  const { target, lockedBrief, memberships, api, request } = copyFixture(db, source.event);
  const copy = () => api.copyRegistrationForm(request);
  for (const update of [
    { status: "cancelled" },
    { status: "published" },
    { id: randomUUID() },
  ] as const) {
    lockedBrief.mockResolvedValueOnce({ ...target, ...update });
    await expect(copy()).rejects.toMatchObject({ code: "conflict" });
  }
  lockedBrief.mockImplementationOnce(async () => {
    memberships.delete(target.id);
    return target;
  });
  await expect(copy()).rejects.toMatchObject({ code: "forbidden" });
  expect(
    await db.select().from(registrationForms).where(eq(registrationForms.eventId, target.id)),
  ).toHaveLength(0);
});

it("管理权限被撤回，事务内不再允许操作名单、答卷及核验凭据", async () => {
  const { signups, writes, overview } = await pendingApplication();
  const standing = vi.spyOn(signups, "standing");
  for (const action of [...writes, overview]) {
    standing.mockResolvedValueOnce(managerStanding).mockResolvedValueOnce({ standing: null });
    await expect(action()).rejects.toMatchObject({ code: "not_found" });
    expect(standing.mock.calls.at(-1)?.[1]).toHaveProperty("select");
  }
  const api = await withResponse();
  vi.spyOn(api.signups, "standing")
    .mockResolvedValueOnce(managerStanding)
    .mockResolvedValue({ standing: null });
  expect((await api.edit(revision)).status).toBe(404);
});

it("取消后只有原创建者能查看和导出名单，管理员即使有管理标记也不行", async () => {
  const { event, overview, signups, events } = await pendingApplication();
  const api = createRosterApi(db, {
    events,
    signups: { ...signups, roster: async () => ({ members: [] }) },
  });
  const report = () => api.reconciliation({ event_id: event.id, user_id: host });
  event.status = "cancelled";
  expect((await overview()).total).toBe(1);
  expect(await report()).toMatchObject({ classes: [], submitted: [] });
  const member = {
    event_id: event.id,
    state: "active",
    role: "member" as const,
    duties: ["admin" as const],
    joined_at: null,
  };
  const check = vi.spyOn(signups, "membership").mockResolvedValue({ member });
  await expect(overview()).rejects.toMatchObject({ code: "forbidden" });
  expect(check.mock.calls.at(-1)?.[1]).toHaveProperty("select");
  const admin = createRosterApi(db, {
    events,
    signups: { ...signups, roster: async () => ({ members: [] }) },
  });
  await expect(admin.reconciliation({ event_id: event.id, user_id: host })).rejects.toMatchObject({
    code: "forbidden",
  });
});
