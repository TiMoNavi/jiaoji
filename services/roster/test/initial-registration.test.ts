import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { RosterImported, type ExpectedRegistration, type RosterImport } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { accessLog, entries, registrationForms, rosters } from "../src/db";
import { createRosterApi, eraseRosterUser } from "../src/public";
import { rosterTransaction } from "../src/service/locking";
import { claimStudent, enrollmentFixture, host, upload, visitor } from "./fixtures/enrollment";
import { manager, text } from "./fixtures/registration-form";
import { change, fixture } from "./fixtures/registration-form-api";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(async () => memory?.pg.close());

const initial = { expected_user_id: host, request_id: randomUUID() };
const empty = { form_version: 0, roster_receipt: null };
const conflict = { code: "conflict" };
const forbidden = { code: "forbidden" };
const check = (id: string, expected: ExpectedRegistration = empty) =>
  rosterTransaction({ db }, id, (tx) => createRosterApi(db).verifyRegistration(tx, id, expected));

function packet(lines = "虚构林,,S001\n虚构岚,+8613800000101,"): RosterImport {
  return {
    filename: "虚构名单.csv",
    content: Buffer.from("姓名,手机,学号\n" + lines).toString("base64"),
    initial_setup: initial,
    methods: ["phone", "student"],
    mapping: { 姓名: "name", 手机: "phone", 学号: "student_id" },
    informed: true,
    admits: true,
  };
}

function rosterDraft() {
  const sample = enrollmentFixture(db, "roster", {
    digest: async ({ phones, emails }) => ({
      phones: phones.map((number) => (number === "+8613800000101" ? "fictional-phone" : null)),
      emails: emails.map(() => null),
    }),
  });
  sample.event.status = "draft";
  const write = (data = packet()) => sample.importRows(data);
  return { ...sample, write, id: sample.event.id };
}

it("同一事务核实创建者和新草稿，首次名单回执与本场唯一写入相符，读名单不作废", async () => {
  const { id, write, signups, events, overview } = rosterDraft();
  const membership = vi.spyOn(signups, "membership");
  const standing = vi.spyOn(signups, "standing");
  await check(id);
  const result = RosterImported.parse(await write());
  expect(result).toMatchObject({ added: 2, skipped: 0, updated: 0, issues: [] });
  const tx = events.lockedBrief.mock.calls[0]![0];
  expect(events.lockedBrief).toHaveBeenCalledWith(tx, id, undefined, { ...initial, user_id: host });
  expect(standing.mock.calls.at(-1)?.[1]).toBe(tx);
  expect(membership.mock.calls.at(-1)?.[1]).toBe(tx);
  const expected = { ...empty, roster_receipt: result.roster_receipt! };
  expect(result.roster_receipt).toBeTruthy();
  await check(id, expected);
  await expect(check(id)).rejects.toMatchObject(conflict);
  await expect(check(rosterDraft().id, expected)).rejects.toMatchObject(conflict);
  await expect(check(id, { ...empty, roster_receipt: randomUUID() })).rejects.toMatchObject(
    conflict,
  );
  expect((await overview()).total).toBe(2);
  await expect(write()).rejects.toMatchObject(conflict);
  await check(id, expected);
});

it("两个窗口同时写入最多成功一次，另一个无法抢走回执", async () => {
  const { id, write, peer } = rosterDraft();
  const results = await Promise.allSettled([write(), peer.import(host, id, packet())]);
  expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  const saved = await db.select().from(accessLog).where(eq(accessLog.eventId, id));
  expect(saved).toHaveLength(1);
  await check(id, { ...empty, roster_receipt: saved[0]!.id });
});

it("导入已执行但提交前中断时，设置、名单、回执都回滚，原草稿还能首次写入", async () => {
  const { id, write } = rosterDraft();
  const transaction = db.transaction.bind(db);
  const interrupted = vi.spyOn(db, "transaction").mockImplementationOnce((run) =>
    transaction(async (tx) => {
      await run(tx);
      throw new Error("虚构提交中断");
    }),
  );
  try {
    await expect(write()).rejects.toThrow("虚构提交中断");
  } finally {
    interrupted.mockRestore();
  }
  await check(id);
  const { roster_receipt } = await write();
  await check(id, { ...empty, roster_receipt: roster_receipt! });
});

it("原创建者只能在发布后核对回执，草稿、普通管理员、已取消或重导后都不返回", async () => {
  const { write, event, signups, overview } = rosterDraft();
  const { roster_receipt } = await write();
  expect(await overview()).not.toHaveProperty("roster_receipt");
  event.status = "published";
  expect((await overview()).roster_receipt).toBe(roster_receipt);
  const membership = vi.spyOn(signups, "membership").mockResolvedValueOnce({
    member: {
      event_id: event.id,
      state: "active",
      role: "member",
      duties: ["admin"],
      joined_at: null,
    },
  });
  expect(await overview()).not.toHaveProperty("roster_receipt");
  expect(membership.mock.calls.at(-1)?.[1]).toHaveProperty("select");
  expect((await overview()).roster_receipt).toBe(roster_receipt);
  event.status = "cancelled";
  expect(await overview()).not.toHaveProperty("roster_receipt");
  const next = rosterDraft();
  await next.write();
  next.event.status = "published";
  await next.importRows({ ...packet(), initial_setup: undefined });
  expect(await next.overview()).not.toHaveProperty("roster_receipt");
});

it("旧入口留下空名单、孤立行、停用问卷或删掉的旧名单，三屏都不能覆盖", async () => {
  const { id, write, importRows, service, overview } = rosterDraft();
  await importRows(upload(["email"], true, "虚构林,,,"));
  expect((await overview()).total).toBe(0);
  await expect(write()).rejects.toMatchObject(conflict);
  await expect(check(id)).rejects.toMatchObject(conflict);
  await service.destroy(host, id);
  await expect(write()).rejects.toMatchObject(conflict);
  await expect(check(id)).rejects.toMatchObject(conflict);
  const orphan = rosterDraft();
  await db.insert(entries).values({ eventId: orphan.id, identityKey: "s:S001", prefill: {} });
  await expect(orphan.write()).rejects.toMatchObject(conflict);
  const other = rosterDraft();
  await db
    .insert(registrationForms)
    .values({ eventId: other.id, version: 1, enabled: false, questions: [] });
  await expect(other.write()).rejects.toMatchObject(conflict);
});

it("清理管理员账号不能让旧回执重新生效，只查看过的其他场次不受影响", async () => {
  const changed = rosterDraft();
  const untouched = rosterDraft();
  for (const sample of [changed, untouched]) {
    await sample.write();
    sample.event.status = "published";
    vi.spyOn(sample.signups, "standing").mockResolvedValue({
      standing: { role: "organizer", participant: true, onsite: true },
    });
    await sample.service.overview(visitor, sample.id);
  }
  await changed.service.configure(visitor, changed.id, { admits: true });
  expect(await changed.overview()).not.toHaveProperty("roster_receipt");
  await eraseRosterUser(db, visitor);
  expect(await changed.overview()).not.toHaveProperty("roster_receipt");
  expect(await untouched.overview()).toHaveProperty("roster_receipt");
});

it("两行名单认领一行不改回执，该人注销后即使剩余行能核验也不能返回原回执", async () => {
  const { id, event, service, write, overview, enrollment } = rosterDraft();
  const { roster_receipt } = await write();
  event.status = "published";
  await service.claim(visitor, claimStudent);
  const pending = (await overview()).entries[0]!.applications[0]!;
  await service.approve(host, id, pending.id);
  expect(await overview()).toMatchObject({ total: 2, claimed: 1, roster_receipt });
  await db.transaction((tx) => eraseRosterUser(tx, visitor));
  expect((await enrollment()).ready).toBe(true);
  const current = await overview();
  expect(current.total).toBe(1);
  expect(current).not.toHaveProperty("roster_receipt");
});

it.each(["重导", "删后重导", "改用途", "核验码", "链接"])(
  "同一时刻%s使原回执失效",
  async (action) => {
    const { id, service, write, configure, importRows } = rosterDraft();
    const { roster_receipt } = await write();
    const legacy = { ...packet(), initial_setup: undefined };
    if (action === "删后重导") await service.destroy(host, id);
    if (action.includes("重导")) await importRows(legacy);
    else if (action === "改用途") await configure(true);
    else await service.credentials(host, id, action === "核验码" ? "code" : "link");
    await expect(check(id, { ...empty, roster_receipt: roster_receipt! })).rejects.toMatchObject(
      conflict,
    );
  },
);

it("错场、首次创建号失效、已发布、报名条件改变、换号或只有管理权时，名单均不落库", async () => {
  const { event, events, signups, id, write } = rosterDraft();
  for (const altered of [
    { id: randomUUID() },
    { status: "published" },
    { join_policy: "approval" },
  ] as const) {
    events.lockedBrief.mockResolvedValueOnce({ ...event, ...altered });
    await expect(write()).rejects.toBeInstanceOf(AppError);
  }
  events.lockedBrief.mockRejectedValueOnce(new AppError("conflict", "原草稿已变化"));
  await expect(write()).rejects.toMatchObject(conflict);
  await expect(
    write({ ...packet(), initial_setup: { ...initial, expected_user_id: visitor } }),
  ).rejects.toMatchObject(forbidden);
  vi.spyOn(signups, "membership").mockResolvedValueOnce({
    member: { event_id: id, state: "active", role: "member", duties: ["admin"], joined_at: null },
  });
  await expect(write()).rejects.toMatchObject(forbidden);
  await check(id);
});

function formDraft() {
  const sample = fixture(db);
  const { event, signups, edit } = sample;
  event.status = "draft";
  event.join_policy = "approval";
  const membership = vi.spyOn(signups, "membership").mockResolvedValue({
    member: { event_id: event.id, state: "active", role: "organizer", duties: [], joined_at: null },
  });
  const setup = { ...initial, expected_user_id: manager.user_id };
  const first = { ...change, initial_setup: setup, questions: [text] };
  return { ...sample, membership, setup, first, write: () => edit(first) };
}

it("问卷首写用同一事务复核账号、草稿和资格，回读只含题版，纯查看不破坏核对", async () => {
  const { event, events, setup, write, membership, request, edit } = formDraft();
  const result = await write();
  expect(result.status).toBe(200);
  const tx = events.lockedBrief.mock.calls[0]![0];
  expect(events.lockedBrief).toHaveBeenCalledWith(tx, event.id, undefined, {
    ...setup,
    user_id: manager.user_id,
  });
  expect(membership.mock.calls[0]![1]).toBe(tx);
  const response = await result.json();
  expect(response).toEqual({
    form: { event_id: event.id, version: 1, enabled: true, questions: [text] },
  });
  const options = { user: manager.user_id };
  expect(await (await request("GET", "", options)).json()).toEqual(response);
  expect((await request("GET", "/answers", options)).status).toBe(200);
  await check(event.id, { ...empty, form_version: 1 });
  await expect(check(event.id)).rejects.toMatchObject(conflict);
  expect((await write()).status).toBe(409);
  expect((await edit({ ...change, version: 1 })).status).toBe(200);
  for (const form_version of [1, 2])
    await expect(check(event.id, { ...empty, form_version })).rejects.toMatchObject(conflict);
});

it("问卷不能用首写覆盖普通后台初版、停用版或空名单，也不能把普通初版认成三屏的写入", async () => {
  for (const enabled of [false, true]) {
    const { edit, event, first } = formDraft();
    expect((await edit({ ...change, enabled })).status).toBe(200);
    expect((await edit({ ...first, version: 1 })).status).toBe(409);
    await expect(check(event.id, { ...empty, form_version: 1 })).rejects.toMatchObject(conflict);
  }
  const { event, write } = formDraft();
  await db.insert(rosters).values({ eventId: event.id, methods: [], createdBy: host });
  expect((await write()).status).toBe(409);
});

it("问卷首写只接受我来审核的新草稿和启用的问题，过期请求不改已有资料", async () => {
  const { write, edit, first, events, event, membership } = formDraft();
  for (const input of [
    { enabled: false },
    { questions: [] },
    { questions: [{ ...text, active: false }] },
    { extra: 1 },
  ]) {
    expect((await edit({ ...first, ...input })).status).toBe(422);
  }
  membership.mockResolvedValueOnce({
    member: {
      event_id: event.id,
      state: "active",
      role: "member",
      duties: ["admin"],
      joined_at: null,
    },
  });
  expect((await write()).status).toBe(403);
  events.lockedBrief.mockRejectedValueOnce(new AppError("conflict", "原草稿已变化"));
  expect((await write()).status).toBe(409);
  events.lockedBrief.mockResolvedValueOnce({ ...event, join_policy: "open" });
  expect((await write()).status).toBe(409);
  event.status = "published";
  expect((await write()).status).toBe(409);
  await check(event.id);
});

it("任何一行有错全批拒收，旧入口仍导入有效部分", async () => {
  const { write, id, importRows } = rosterDraft();
  const bad = ["只有名字,,", "手机,123,", "虚构林,,S001", "姓名,,没有学号", "虚构星,,12E5"];
  for (const row of bad) {
    await expect(write(packet("虚构林,,S001\n" + row))).rejects.toMatchObject({
      code: "validation_failed",
    });
    await check(id);
  }
  const result = await importRows({
    ...packet("虚构林,,S001\n只有名字,,"),
    initial_setup: undefined,
  });
  expect(result.added).toBe(1);
  expect(result.issues).toHaveLength(1);
  expect(result).not.toHaveProperty("roster_receipt");
});

it("不接受无告知、只填资料、核验码、个人链接、邮箱和预授职责", async () => {
  const { id, write } = rosterDraft();
  for (const overrides of [
    { informed: false },
    { admits: false },
    { methods: ["student_code"] },
    { methods: ["student", "link"] },
    { methods: ["email"] },
    { mapping: { 姓名: "name", 手机: "duty", 学号: "student_id" } },
  ]) {
    await expect(write({ ...packet(), ...overrides } as RosterImport)).rejects.toMatchObject({
      code: "validation_failed",
    });
  }
  expect(await db.select().from(rosters).where(eq(rosters.eventId, id))).toHaveLength(0);
  await check(id);
});
