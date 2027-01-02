import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { RegistrationMine } from "@jiaoji/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { registrationAnswers, registrationForms } from "../src/db";
import { createRosterApi, eraseRosterUser, removeEventRoster } from "../src/public";
import { claimEmail, claimStudent, host, second, upload, visitor } from "./fixtures/enrollment";
import { copyFixture, input, serviceFixture } from "./fixtures/registration-form-service";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(async () => memory?.pg.close());

const needsAnswers = { code: "conflict", details: { registration_required: true } };
const suggestion = input.answers;

async function setup() {
  const fixture = serviceFixture(db);
  expect((await fixture.edit()).status).toBe(200);
  await fixture.importRows(upload(["student", "email"]));
  const read = async (user = visitor) =>
    RegistrationMine.parse(await (await fixture.mine(user)).json());
  const prefill = async (user = visitor) => {
    const mine = await read(user);
    if (!mine.enabled) throw new Error("示例活动已启用必答题");
    return mine.prefill;
  };
  const apply = (user = visitor) => fixture.service.claim(user, claimStudent);
  const pending = async () => (await fixture.overview()).entries[0]!.applications[0]!.id;
  const approve = (id: string) => fixture.service.approve(host, fixture.event.id, id);
  return { ...fixture, read, prefill, apply, pending, approve };
}

it("正式注册的路由与内部完成查询只读本场本人，缺答卷不放行", async () => {
  const { read, submit, complete } = await setup();
  expect(await read()).toMatchObject({ enabled: true, complete: false, sheet: null });
  expect(await complete()).toEqual({ complete: false });
  expect((await submit()).status).toBe(200);
  expect(await complete()).toEqual({ complete: true });
  expect(await complete(second)).toEqual({ complete: false });
});

it("强核验可先预填必答题，未交不直通，重试入场时仍核对原凭据", async () => {
  const { event, service, peer, admit, submit, prefill, saveOnboarding } = await setup();
  await expect(service.claim(visitor, claimEmail)).rejects.toMatchObject(needsAnswers);
  expect(admit).not.toHaveBeenCalled();
  expect(await prefill()).toEqual(suggestion);
  expect(await prefill(second)).toEqual([]);
  expect((await peer.mine(visitor, event.id)).prefill).toBeNull();
  expect((await submit(visitor, { ...input, confirm_prefill: false })).status).toBe(422);
  expect((await submit()).status).toBe(200);
  expect(admit).not.toHaveBeenCalled();
  expect((await peer.claim(visitor, claimStudent)).state).toBe("awaiting");
  expect((await peer.claim(visitor, claimEmail)).admitted).toBe(true);
  expect(admit).toHaveBeenCalledExactlyOnceWith({
    event_id: event.id,
    user_id: visitor,
    duties: ["guest", "judge", "staff"],
  });
  expect(saveOnboarding).not.toHaveBeenCalled();
});

it("只报学号没有预填，人工批准仅给对应申请人；答完再入场仍只带嘉宾职责", async () => {
  const { event, apply, pending, approve, prefill, submit, admit, peer } = await setup();
  await apply();
  const approved = await pending();
  await apply(second);
  expect(await prefill()).toEqual([]);
  expect(await prefill(second)).toEqual([]);
  await approve(approved);
  expect(admit).not.toHaveBeenCalled();
  expect(await prefill()).toEqual(suggestion);
  expect(await prefill(second)).toEqual([]);
  await expect(apply()).rejects.toMatchObject(needsAnswers);
  expect((await submit()).status).toBe(200);
  const wrong = await peer.claim(visitor, { ...claimStudent, student_id: "OTHER" });
  expect(wrong).toMatchObject({ state: "awaiting", prefill: null });
  expect((await peer.claim(visitor, claimStudent)).admitted).toBe(true);
  expect(admit).toHaveBeenCalledExactlyOnceWith({
    event_id: event.id,
    user_id: visitor,
    duties: ["guest"],
  });
});

it("拒绝原申请后，重报学号不会带出之前核准的建议或入场资格", async () => {
  const { event, apply, pending, approve, prefill, peer, submit, admit } = await setup();
  await apply();
  const id = await pending();
  await approve(id);
  await peer.reject(host, event.id, id);
  expect(await prefill()).toEqual([]);
  await submit();
  expect((await apply()).state).toBe("awaiting");
  expect(await pending()).not.toBe(id);
  expect(admit).not.toHaveBeenCalled();
});

it.each(["student", "email"])("%s 核验后重导同一学号换人，原授权失效", async (method) => {
  const { service, apply, pending, approve, importRows, prefill, submit, admit } = await setup();
  if (method === "student") {
    await apply();
    await approve(await pending());
  } else {
    await expect(service.claim(visitor, claimEmail)).rejects.toMatchObject(needsAnswers);
  }
  expect(await prefill()).toEqual(suggestion);
  await importRows(upload(["student", "email"], true, "虚构禾,he@example.invalid,S001,工作人员"));
  expect(await prefill()).toEqual([]);
  await submit();
  expect((await apply()).state).toBe("awaiting");
  expect((await service.claim(visitor, claimEmail)).state).toBe("not_found");
  expect(admit).not.toHaveBeenCalled();
});

it("移出时阻止表单和认领，撤销临时授权，即使恢复邀请也须重新核验", async () => {
  const { service, states, mine, prefill, submit } = await setup();
  await expect(service.claim(visitor, claimEmail)).rejects.toMatchObject(needsAnswers);
  states.set(visitor, "removed");
  expect((await mine()).status).toBe(403);
  expect((await submit()).status).toBe(403);
  await expect(service.claim(visitor, claimEmail)).rejects.toMatchObject({ code: "forbidden" });
  states.delete(visitor);
  expect(await prefill()).toEqual([]);
});

it("核验码换发会撤销旧预填，仍要用新凭据重新核验", async () => {
  const { service, event, importRows, prefill } = await setup();
  await importRows(upload(["student_code"]));
  const issue = async () => (await service.credentials(host, event.id, "code")).items[0]!.secret;
  const secret = await issue();
  const request = { ...claimStudent, method: "student_code" as const, secret };
  await expect(service.claim(visitor, request)).rejects.toMatchObject(needsAnswers);
  expect(await prefill()).toEqual(suggestion);
  const replacement = await issue();
  expect(await prefill()).toEqual([]);
  expect((await service.claim(visitor, request)).state).toBe("not_found");
  await expect(service.claim(visitor, { ...request, secret: replacement })).rejects.toMatchObject(
    needsAnswers,
  );
  expect(await prefill()).toEqual(suggestion);
});

it("只填资料的名单允许先确认归属，不因为必答题缺失而直通", async () => {
  const { configure, service, prefill, complete, admit } = await setup();
  await configure(false);
  expect(await service.claim(visitor, claimEmail)).toMatchObject({
    admitted: false,
    state: "claimed",
    prefill: { name: "虚构林" },
  });
  expect(await prefill()).toEqual(suggestion);
  expect(await complete()).toEqual({ complete: false });
  expect(admit).not.toHaveBeenCalled();
});

it("关闭该核验方式后再打开，先前的临时授权不恢复", async () => {
  const { service, importRows, prefill } = await setup();
  await expect(service.claim(visitor, claimEmail)).rejects.toMatchObject(needsAnswers);
  await importRows(upload(["student"]));
  expect(await prefill()).toEqual([]);
  await importRows(upload(["student", "email"]));
  expect(await prefill()).toEqual([]);
});

it("换成只填资料再改回直通，不沿用原来的临时核验", async () => {
  const { service, configure, prefill } = await setup();
  await expect(service.claim(visitor, claimEmail)).rejects.toMatchObject(needsAnswers);
  await configure(false);
  await configure(true);
  expect(await prefill()).toEqual([]);
});

it("注销删本人草稿和提交，不动他人；删场先清答卷和题版，不影响别场", async () => {
  const first = await setup();
  const next = await setup();
  await first.submit();
  await first.submit(second);
  await next.submit(second);
  await db
    .insert(registrationAnswers)
    .values({ eventId: next.event.id, userId: visitor, version: 1, answers: [] });
  await eraseRosterUser(db, visitor);
  expect(
    await db.select().from(registrationAnswers).where(eq(registrationAnswers.userId, visitor)),
  ).toEqual([]);
  expect(await first.complete(second)).toEqual({ complete: true });
  await removeEventRoster(db, first.event.id);
  await removeEventRoster(db, first.event.id);
  expect(
    await db
      .select()
      .from(registrationAnswers)
      .where(eq(registrationAnswers.eventId, first.event.id)),
  ).toEqual([]);
  expect(
    await db.select().from(registrationForms).where(eq(registrationForms.eventId, first.event.id)),
  ).toEqual([]);
  expect(await next.complete(second)).toEqual({ complete: true });
});

it("内部复制查两场原始身份，管理员、被移出、已发布、缺权限客户端或同场都不能复制", async () => {
  const { event, submit } = await setup();
  await submit();
  const { api, target, memberships, request } = copyFixture(db, event);
  const copy = () => api.copyRegistrationForm(request);
  await expect(createRosterApi(db).copyRegistrationForm(request)).rejects.toMatchObject({
    code: "unavailable",
  });
  await expect(api.copyRegistrationForm({ ...request, user_id: visitor })).rejects.toMatchObject({
    code: "forbidden",
  });
  await expect(
    api.copyRegistrationForm({ ...request, source_event_id: target.id }),
  ).rejects.toMatchObject({ code: "conflict" });
  for (const id of [event.id, target.id]) {
    const original = memberships.get(id)!;
    memberships.set(id, { ...original, role: "member", duties: ["admin"] });
    await expect(copy()).rejects.toMatchObject({ code: "forbidden" });
    memberships.set(id, { ...original, state: "removed" });
    await expect(copy()).rejects.toMatchObject({ code: "forbidden" });
    memberships.set(id, original);
  }
  target.status = "published";
  await expect(copy()).rejects.toMatchObject({ code: "conflict" });
  expect(
    await db.select().from(registrationForms).where(eq(registrationForms.eventId, target.id)),
  ).toEqual([]);
  target.status = "draft";
  expect(await copy()).toEqual({});
  expect(await copy()).toEqual({});
  expect(await api.registrationComplete({ event_id: target.id, user_id: visitor })).toEqual({
    complete: false,
  });
});

it("创建者注销后旧邀请和临时核验不展示预填，也不能开答卷、存草稿或提交", async () => {
  const { event, service, prefill, states, draft, mine, submit, complete } = await setup();
  await expect(service.claim(visitor, claimEmail)).rejects.toMatchObject(needsAnswers);
  expect(await prefill()).toEqual(suggestion);
  expect((await draft()).status).toBe(200);
  Object.assign(event, { admissions_closed: true });
  for (const who of [visitor, second]) {
    const closed = await mine(who);
    expect(closed.status).toBe(409);
    expect(await closed.json()).toEqual({
      error: expect.objectContaining({
        code: "conflict",
        message: expect.stringContaining("停止"),
      }),
    });
    expect((await draft(who)).status).toBe(409);
    expect((await submit(who)).status).toBe(409);
    expect(await complete(who)).toEqual({ complete: false });
  }
  expect(states.size).toBe(0);
});
it.each(["active", "pending"] as const)(
  "创建者注销后保留 %s 原答卷，只能看本人已交版本，不新增答卷",
  async (state) => {
    const { event, read, states, draft, submit, revision, version } = await setup();
    expect((await submit()).status).toBe(200);
    states.set(visitor, state);
    expect((await revision()).status).toBe(200);
    Object.assign(event, { admissions_closed: true });
    expect(await read()).toMatchObject({
      form: { version: 1 },
      sheet: { status: "submitted", answers: input.answers },
      prefill: [],
      submitted_versions: [1],
    });
    expect((await version(visitor, 1)).status).toBe(200);
    expect((await version(visitor, 2)).status).toBe(409);
    expect((await version(second, 1)).status).toBe(409);
    expect((await draft()).status).toBe(409);
    expect((await submit(visitor, { ...input, version: 2 })).status).toBe(409);
    expect(states.get(visitor)).toBe(state);
  },
);

it("注销消息延迟时，名单申请、手工批准和本人答卷都复核账号，管理者仍可查看既有记录", async () => {
  const { apply, pending, approve, service, event, events, mine, submit, overview, admit } =
    await setup();
  await apply();
  const id = await pending();
  events.brief.mockImplementation(async (request) => ({
    event: request.admission ? { ...event, admissions_closed: true } : event,
  }));
  const stopped = { code: "conflict", message: expect.stringContaining("停止") };
  await expect(service.claim(visitor, claimEmail)).rejects.toMatchObject(stopped);
  await expect(approve(id)).rejects.toMatchObject(stopped);
  expect((await mine()).status).toBe(409);
  expect((await submit()).status).toBe(409);
  expect((await overview()).awaiting).toBe(1);
  expect(admit).not.toHaveBeenCalled();
});
