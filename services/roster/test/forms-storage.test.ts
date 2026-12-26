import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import {
  RegistrationDraftResult,
  RegistrationFormResult,
  RegistrationMine,
  RegistrationSubmissions,
  RegistrationSubmitResult,
} from "@jiaoji/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { accessLog, entries } from "../src/db";
import { copyRegistrationForm, registrationComplete } from "../src/forms";
import { registrationAnswers, registrationForms } from "../src/forms/tables";
import {
  answers,
  badge,
  manager,
  many,
  member,
  otherEvent,
  owner,
  secondId,
  single,
  submission,
  text,
  writing,
} from "./fixtures/registration-form";
import { change, fixture } from "./fixtures/registration-form-api";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;

beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);

afterAll(async () => memory?.pg.close());

const admin = { user: manager.user_id };
const draft = { version: 1, answers: [writing] };
const submit = "/mine/submit";
const save = "/mine/draft";

it("读写都要登录，全部写入都检查请求来源，场内工作人员没有管理权", async () => {
  const { request, edit } = fixture(db);
  for (const suffix of ["", "/mine", "/answers"]) {
    expect((await request("GET", suffix, { user: null })).status).toBe(401);
  }
  for (const [method, path, body] of [
    ["PUT", "", change],
    ["PUT", save, draft],
    ["POST", submit, submission],
  ] as const) {
    expect((await request(method, path, { user: null, body })).status).toBe(401);
    const options = { ...admin, body, from: "https://other.example.invalid" };
    expect((await request(method, path, options)).status).toBe(403);
  }
  expect((await request("PUT", "", { user: member.user_id, body: change })).status).toBe(403);
  expect((await request("GET", "/answers", { user: member.user_id })).status).toBe(403);
  expect((await request("GET", "", { ...admin, eventId: otherEvent })).status).toBe(404);
  expect((await edit()).status).toBe(200);
});

it("首次报名和退出后必须提供有效的本场邀请，待审或已入场可查本人", async () => {
  const { request, edit, states } = fixture(db);
  await edit();
  for (const invite of [null, "NOT-OURS", "x".repeat(21)]) {
    expect((await request("GET", "/mine", { invite })).status).toBe(404);
  }
  expect((await request("GET", "/mine", { eventId: otherEvent })).status).toBe(404);
  expect((await request("PUT", save, { invite: null, body: draft })).status).toBe(404);
  expect((await request("POST", submit, { invite: null, body: submission })).status).toBe(404);
  for (const state of ["active", "pending"]) {
    states.set(owner.user_id, state);
    expect((await request("GET", "/mine", { invite: null })).status).toBe(200);
  }
  states.set(owner.user_id, "left");
  expect((await request("GET", "/mine", { invite: null })).status).toBe(404);
  expect((await request("GET", "/mine")).status).toBe(200);
});

it("被移出、活动未发布、已结束或场次不符，一律停止读写", async () => {
  const { request, edit, event, states, signups } = fixture(db);
  event.status = "draft";
  expect((await edit()).status).toBe(200);
  expect((await request("GET", "/mine")).status).toBe(404);
  event.status = "published";
  event.ends_at = "2027-03-08T03:00:00.000Z";
  expect((await request("GET", "/mine")).status).toBe(410);
  expect((await request("POST", submit, { body: submission })).status).toBe(410);
  event.ends_at = null;
  states.set(owner.user_id, "removed");
  expect((await request("GET", "/mine")).status).toBe(403);
  expect((await request("PUT", save, { body: draft })).status).toBe(403);
  expect((await request("POST", submit, { body: submission })).status).toBe(403);
  states.set(manager.user_id, "removed");
  expect((await request("GET", "/answers", admin)).status).toBe(404);
  vi.spyOn(signups, "membership").mockResolvedValue({
    member: { event_id: otherEvent, role: "member", state: "active", duties: [], joined_at: null },
  });
  expect((await request("GET", "/mine", { invite: null })).status).toBe(404);
});

it("草稿可漏填，提交失败保留原稿，草稿不出现在管理者列表和别人名下", async () => {
  const { request, edit, complete } = fixture(db);
  expect(await complete()).toBe(true);
  expect(await (await request("GET", "/mine")).json()).toEqual({ enabled: false, complete: true });
  await edit();
  expect(await complete()).toBe(false);
  expect((await request("PUT", save, { body: draft })).status).toBe(200);
  const incomplete = { ...submission, answers: [writing] };
  expect((await request("POST", submit, { body: incomplete })).status).toBe(422);
  expect(await complete()).toBe(false);
  const mine = await request("GET", "/mine");
  expect(mine.headers.get("Cache-Control")).toBe("no-store");
  expect(await mine.json()).toMatchObject({ sheet: { status: "draft", answers: [writing] } });
  const list = await request("GET", "/answers", admin);
  expect(await list.json()).toMatchObject({ items: [] });
  expect(await (await request("GET", "/mine", { user: member.user_id })).json()).toMatchObject({
    sheet: null,
  });
  expect((await request("GET", "/mine?user_id=" + member.user_id)).status).toBe(422);
  expect(
    (await request("POST", submit, { body: { ...submission, user_id: member.user_id } })).status,
  ).toBe(422);
  expect((await request("POST", submit, { body: submission })).status).toBe(200);
  expect(await complete()).toBe(true);
  expect(await complete(member.user_id)).toBe(false);
  expect((await request("PUT", save, { body: draft })).status).toBe(409);
});

it("同号同内容并发只写一次，重排仍是重试，改内容或改号不覆盖已交答卷", async () => {
  const { request, edit, event, onboarding } = fixture(db);
  await edit();
  const replies = await Promise.all(
    [submission, submission].map((body) => request("POST", submit, { body })),
  );
  const results = await Promise.all(replies.map((reply) => reply.json()));
  expect(results).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ replayed: true }),
      expect.objectContaining({ replayed: false }),
    ]),
  );
  const reordered = { ...submission, answers: [...answers].reverse() };
  expect(await (await request("POST", submit, { body: reordered })).json()).toMatchObject({
    replayed: true,
  });
  const changed = {
    ...submission,
    answers: [{ ...writing, value: "改名了" }, ...answers.slice(1)],
  };
  expect((await request("POST", submit, { body: changed })).status).toBe(409);
  const other = { ...submission, submission_id: secondId };
  expect((await request("POST", submit, { body: other })).status).toBe(409);
  const rows = await db
    .select()
    .from(registrationAnswers)
    .where(eq(registrationAnswers.eventId, event.id));
  expect(rows).toHaveLength(1);
  expect(rows[0]?.answers).toContainEqual(writing);
  expect(onboarding.saveOnboarding).not.toHaveBeenCalled();
});

it("版本并发冲突，旧答卷依原题读取，只停用和加选填不影响已交者", async () => {
  const { request, edit, complete } = fixture(db);
  expect((await Promise.all([edit(), edit()])).map((reply) => reply.status).sort()).toEqual([
    200, 409,
  ]);
  await request("POST", submit, { body: submission });
  const questions = [
    text,
    { ...single, active: false },
    many,
    { ...text, id: "more", required: false },
  ];
  expect((await edit({ ...change, version: 1, questions })).status).toBe(200);
  expect(await complete()).toBe(true);
  const mine = await (await request("GET", "/mine")).json();
  expect(mine).toMatchObject({
    form: { version: 2 },
    sheet: null,
    complete: true,
    submitted_versions: [1],
  });
  expect(JSON.stringify(mine)).not.toContain(single.label);
  const old = await request("GET", "/mine?version=1");
  expect(await old.json()).toMatchObject({
    form: { version: 1 },
    sheet: { answers: expect.arrayContaining([badge]) },
  });
  expect((await request("GET", "/mine?version=1", { user: member.user_id })).status).toBe(404);
  const stale = { ...submission, submission_id: secondId };
  expect((await request("POST", submit, { body: stale })).status).toBe(409);
  expect((await request("PUT", save, { body: { ...draft, version: 2 } })).status).toBe(200);
  expect(await complete()).toBe(true);
});

it("必填题改动须再答，旧编号不能用于新版，重放旧提交也不能解锁新版", async () => {
  const { request, edit, complete } = fixture(db);
  await edit();
  await request("POST", submit, { body: submission });
  const changed = [{ ...text, label: "纸桥承重目标" }];
  await edit({ ...change, version: 1, questions: changed });
  expect(await complete()).toBe(false);
  const revised = { ...submission, version: 2, answers: [writing] };
  expect((await request("POST", submit, { body: revised })).status).toBe(409);
  expect(await (await request("POST", submit, { body: submission })).json()).toMatchObject({
    replayed: true,
  });
  expect(await complete()).toBe(false);
  const body = { ...revised, submission_id: secondId };
  expect((await request("POST", submit, { body })).status).toBe(200);
  expect(await complete()).toBe(true);
});

it("管理者只能读本场已交答卷，可按版本和人筛选；记录访问，不记录回答", async () => {
  const { event, request, edit } = fixture(db);
  await edit();
  await request("POST", submit, { body: submission });
  await request("POST", submit, { user: member.user_id, body: submission });
  await edit({ version: 1, enabled: false, questions: change.questions });
  const old = await request("GET", "?version=1", admin);
  expect(await old.json()).toMatchObject({ form: { enabled: true, version: 1 } });
  const list = await request("GET", "/answers?version=1", admin);
  expect(await list.json()).toMatchObject({
    items: expect.arrayContaining([expect.objectContaining({ user_id: member.user_id })]),
  });
  const filtered = await request("GET", "/answers?version=1&user_id=" + owner.user_id, admin);
  expect(await filtered.json()).toMatchObject({
    items: [{ user_id: owner.user_id, answers: expect.arrayContaining([writing]) }],
  });
  expect((await request("GET", "/answers?version=0", admin)).status).toBe(422);
  expect((await request("GET", "/answers?user_id=wrong", admin)).status).toBe(422);
  const logs = await db.select().from(accessLog).where(eq(accessLog.eventId, event.id));
  expect(logs).toContainEqual(
    expect.objectContaining({ action: "read_registration_answers", actorId: manager.user_id }),
  );
  expect(JSON.stringify(logs)).not.toContain(writing.value);
});

it("停用与全选填都不阻挡，停用时本人只收到状态，重试不重复写入", async () => {
  const { request, edit, complete } = fixture(db);
  await edit({ ...change, questions: [{ ...text, required: false }] });
  expect(await complete()).toBe(true);
  const input = { ...submission, answers: [writing] };
  await request("POST", submit, { body: input });
  await edit({ ...change, version: 1, enabled: false });
  expect(await complete(member.user_id)).toBe(true);
  for (const suffix of ["/mine", "/mine?version=1"]) {
    expect(await (await request("GET", suffix)).json()).toEqual({ enabled: false, complete: true });
  }
  expect((await request("PUT", save, { body: { ...draft, version: 2 } })).status).toBe(409);
  expect(await (await request("POST", submit, { body: input })).json()).toEqual({ replayed: true });
});

it("名单只为已核对者预填显式字段，未确认不提交，不带凭据或原始材料", async () => {
  const { request, edit, event } = fixture(db);
  expect(
    (await edit({ ...change, questions: [{ ...text, prefill_field: "student_id" }] })).status,
  ).toBe(422);
  expect(
    (await edit({ ...change, questions: [{ ...single, prefill_field: "name" }] })).status,
  ).toBe(422);
  const questions = [{ ...text, prefill_field: "name" }];
  expect((await edit({ ...change, questions })).status).toBe(200);
  const prefill = { name: writing.value, role: "参会者", material: "不公开材料" };
  await db.insert(entries).values({
    eventId: event.id,
    identityKey: "fictional",
    prefill,
    status: "awaiting",
    claimedBy: owner.user_id,
    studentId: "not-for-answers",
  });
  expect(await (await request("GET", "/mine")).json()).toMatchObject({
    prefill: [],
    complete: false,
  });
  await db.update(entries).set({ status: "claimed" }).where(eq(entries.eventId, event.id));
  const mine = await (await request("GET", "/mine")).json();
  expect(mine).toMatchObject({ prefill: [writing], sheet: null, complete: false });
  expect(JSON.stringify(mine)).not.toMatch(/不公开材料|not-for-answers/);
  expect(await (await request("GET", "/mine", { user: member.user_id })).json()).toMatchObject({
    prefill: [],
  });
  const body = { ...submission, answers: [writing] };
  expect((await request("POST", submit, { body })).status).toBe(422);
  expect((await request("POST", submit, { body: { ...body, confirm_prefill: true } })).status).toBe(
    200,
  );
});

it("页面收到的管理与本人响应符合共享类型", async () => {
  const { request, edit } = fixture(db);
  RegistrationMine.parse(await (await request("GET", "/mine")).json());
  RegistrationFormResult.parse(await (await edit()).json());
  RegistrationDraftResult.parse(await (await request("PUT", save, { body: draft })).json());
  RegistrationMine.parse(await (await request("GET", "/mine")).json());
  RegistrationSubmitResult.parse(
    await (await request("POST", submit, { body: submission })).json(),
  );
  RegistrationSubmissions.parse(await (await request("GET", "/answers", admin)).json());
  const mine = RegistrationMine.parse(await (await request("GET", "/mine")).json());
  expect(mine).toMatchObject({ enabled: true, complete: true, sheet: { status: "submitted" } });
});

it("查询中断时不能按未开启放行，也不能误报未填写", async () => {
  const { complete } = fixture(db);
  const interrupted = new Error("虚构的读取中断");
  const query = vi.spyOn(db, "transaction").mockRejectedValueOnce(interrupted);
  try {
    await expect(complete()).rejects.toBe(interrupted);
  } finally {
    query.mockRestore();
  }
});

it("写入中断只给出重试提示，屏蔽驱动返回的带参数错误", async () => {
  const { request, edit } = fixture(db);
  await edit();
  const query = vi.spyOn(db, "transaction").mockRejectedValueOnce(new Error("虚构答卷参数"));
  try {
    const response = await request("POST", submit, { body: submission });
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("虚构答卷参数");
  } finally {
    query.mockRestore();
  }
});

it("超出存储范围的版本和不可存储的文字都在写入前拒绝", async () => {
  const { request, edit } = fixture(db);
  const invalid = { ...text, label: "问题\u0000名称" };
  expect((await edit({ ...change, questions: [invalid] })).status).toBe(422);
  await edit();
  const tooLarge = { ...submission, version: 2147483648 };
  expect((await request("POST", submit, { body: tooLarge })).status).toBe(422);
  for (const value of ["回答\u0000内容", "\ud800", "\udfff"]) {
    const body = { ...draft, answers: [{ ...writing, value }] };
    expect((await request("PUT", save, { body })).status).toBe(422);
  }
  const emoji = { ...draft, answers: [{ ...writing, value: "纸桥🌉" }] };
  expect((await request("PUT", save, { body: emoji })).status).toBe(200);
});

it("复制仅启用题与选项，目标独立，重试不会覆盖，也不复制已答状态", async () => {
  const { event, request, edit } = fixture(db);
  const target = randomUUID();
  await edit({ ...change, questions: [text, single, { ...many, active: false }] });
  await request("POST", submit, { body: { ...submission, answers: [writing, badge] } });
  await Promise.all([1, 2].map(() => copyRegistrationForm(db, event.id, target)));
  await edit({ ...change, version: 1 });
  await copyRegistrationForm(db, event.id, target);
  const copies = await db
    .select()
    .from(registrationForms)
    .where(eq(registrationForms.eventId, target));
  expect(copies).toMatchObject([{ version: 1, enabled: true, questions: [text, single] }]);
  expect(await registrationComplete(db, target, owner.user_id)).toBe(false);
  expect(
    await db.select().from(registrationAnswers).where(eq(registrationAnswers.eventId, target)),
  ).toEqual([]);
  await edit({ ...change, version: 2, enabled: false });
  const emptyTarget = randomUUID();
  await copyRegistrationForm(db, event.id, emptyTarget);
  expect(
    await db.select().from(registrationForms).where(eq(registrationForms.eventId, emptyTarget)),
  ).toEqual([]);
});
