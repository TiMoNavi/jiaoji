import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { ActivityHomeModule, type RecordConfig, type RecordData } from "@jiaoji/schema";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { createActivityCards } from "../src/cards";
import { copyRows } from "../src/copy/rows";
import { activities, activityActions } from "../src/db";
import { commitScope } from "../src/records/scope";
import { createActivityService, eraseActivityData } from "../src/service";
import {
  allowlist,
  approval,
  block,
  config,
  entry,
  kind,
  unavailable,
  values,
} from "./external-fixture";
import {
  admin,
  conference,
  drawing,
  endsAt,
  guest,
  opensAt,
  outsider,
  owner,
  peer,
  staff,
} from "./fixtures/conference";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60000);
afterAll(async () => memory?.pg.close());
beforeEach(() => {
  vi.stubEnv(allowlist, entry);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

async function opened(settings: RecordConfig = {}) {
  const room = conference(db);
  const { id, service } = room;
  const draft = await service.create(owner, id, { kind, open: true });
  expect(draft.open).toBe(false);
  const view = await service.update(owner, id, draft.id, {
    version: 0,
    open: true,
    config: { ...config, ...settings },
  });
  const proof = (by = guest) => ({
    version: view.version,
    expected_user_id: by,
    commit_scope: commitScope(view.id, by, room.admissions.get(by)!),
  });
  const submit = (by = guest, input: unknown = values, request?: string) =>
    room.act(by, view.id, "submit", { ...proof(by), values: input }, request);
  const withdraw = (record: string, by = guest, request?: string) =>
    room.act(by, view.id, "withdraw", { ...proof(by), id: record }, request);
  const data = async (by = guest) => (await room.view(by, view.id)) as RecordData;
  return { ...room, board: view.id, proof, submit, withdraw, data };
}

it("双重同意只对当前窗口生效，平台默认关闭，其他板块仍可使用", async () => {
  const room = conference(db);
  const { service, id } = room;
  vi.stubEnv(allowlist, undefined);
  const draft = await service.create(owner, id, { kind });
  await expect(
    service.update(owner, id, draft.id, { version: 0, open: true }),
  ).rejects.toMatchObject({ code: "forbidden" });
  await expect(
    service.update(owner, id, draft.id, { version: 0, config, open: true }),
  ).rejects.toMatchObject({ code: "validation_failed" });
  vi.stubEnv(allowlist, entry);
  await expect(
    service.update(guest, id, draft.id, { version: 0, config, open: true }),
  ).rejects.toMatchObject({ code: "forbidden" });
  await expect(
    service.update(owner, id, draft.id, { version: 0, open: true }),
  ).rejects.toMatchObject({ code: "forbidden" });
  await service.update(owner, id, draft.id, { version: 0, config });
  expect(await room.view(guest, draft.id)).toEqual(unavailable);
  await service.update(owner, id, draft.id, { version: 1, open: true });
  expect(await room.view(guest, draft.id)).toMatchObject({ window: approval });
  vi.stubEnv(allowlist, "*");
  expect(await room.view(guest, draft.id)).toEqual(unavailable);
  expect((await room.schedule([drawing])).open).toBe(true);
  await service.update(owner, id, draft.id, { version: 2, open: false });
  await service.remove(owner, id, draft.id);
  expect((await service.list(guest, id)).items.map((item) => item.kind)).toEqual(["schedule"]);
});

it("回声只给本人，本场其他角色、助手、首页摘要、动作回执和下载都不带内容", async () => {
  const room = await opened();
  await room.submit();
  const data = await room.data();
  expect(data.mine).toEqual([{ id: expect.any(String), mine: true, values }]);
  expect(data.content?.questions).toEqual(block.collection!.fields);
  expect(data.commit_scope).toBe(room.proof().commit_scope);
  expect(data.can_submit).toBe(false);
  expect(data.can_withdraw).toBe(true);
  const assistant = await room.service.list(guest, room.id, "assistant");
  expect(assistant.items[0]?.data).toEqual(unavailable);
  const others = await Promise.all([peer, staff, admin, owner].map(room.data));
  for (const visible of others) {
    expect(visible.mine).toEqual([]);
    expect(visible.items).toBeUndefined();
    expect(visible.count).toBeUndefined();
  }
  const actions = await db
    .select({ input: activityActions.input })
    .from(activityActions)
    .where(eq(activityActions.activityId, room.board));
  const output = JSON.stringify([
    others,
    assistant,
    actions,
    await room.service.report(owner, room.id),
  ]);
  for (const text of [guest, room.admissions.get(guest)!, values.note, data.mine[0]!.id])
    expect(output).not.toContain(text);
  await expect(room.data(outsider)).rejects.toMatchObject({ code: "not_found" });
  expect(await room.notices()).toEqual([]);
});

it("限制固定字段、长度和联系方式，跨人、跨板块和跨场提交或撤回均被拒绝", async () => {
  const room = await opened();
  for (const answers of [
    {},
    { note: " " },
    { note: "a".repeat(121) },
    { note: "demo@example.invalid" },
    { note: guest },
    { ...values, title: "旁路" },
  ])
    await expect(room.submit(guest, answers)).rejects.toMatchObject({ code: "validation_failed" });
  const other = await room.service.create(owner, room.id, { kind });
  await room.service.update(owner, room.id, other.id, { version: 0, open: true, config });
  const payload = { ...room.proof(), values };
  await expect(room.act(peer, room.board, "submit", payload)).rejects.toMatchObject({
    code: "forbidden",
  });
  await expect(room.act(guest, other.id, "submit", payload)).rejects.toMatchObject({
    code: "forbidden",
  });
  await expect(conference(db).act(guest, room.board, "submit", payload)).rejects.toMatchObject({
    code: "not_found",
  });
  await expect(room.act(owner, room.board, "notify", {})).rejects.toMatchObject({
    code: "not_found",
  });
  await expect(
    room.act(guest, room.board, "submit", { ...payload, other_id: other.id }),
  ).rejects.toMatchObject({ code: "validation_failed" });
  await room.submit();
  const id = (await room.data()).mine[0]!.id;
  await expect(room.withdraw(id, peer)).rejects.toMatchObject({ code: "not_found" });
  expect(((await room.view(guest, other.id)) as RecordData).mine).toEqual([]);
});

it("同一回执不重复落记录，更换内容、撤销授权或跨次入场后原回执失效", async () => {
  const room = await opened();
  const request = randomUUID();
  const payload = { ...room.proof(), values };
  const send = () => room.act(guest, room.board, "submit", payload, request);
  await send();
  await send();
  await room.submit();
  expect((await room.data()).mine).toHaveLength(1);
  await expect(room.submit(guest, { note: "另一句" }, request)).rejects.toMatchObject({
    code: "conflict",
  });
  vi.stubEnv(allowlist, entry + "0");
  await expect(send()).rejects.toMatchObject({ code: "forbidden" });
  expect(await room.data()).toEqual(unavailable);
  vi.stubEnv(allowlist, entry);
  room.admissions.set(guest, randomUUID());
  await expect(send()).rejects.toMatchObject({ code: "forbidden" });
  expect((await room.data()).mine).toEqual([]);
  await room.submit();
  const record = (await room.data()).mine[0]!.id;
  const withdrawal = randomUUID();
  await room.withdraw(record, guest, withdrawal);
  await room.withdraw(record, guest, withdrawal);
  expect((await room.data()).mine).toEqual([]);
  room.admissions.set(guest, randomUUID());
  await expect(room.withdraw(record, guest, withdrawal)).rejects.toMatchObject({
    code: "conflict",
  });
});

it("截止前后复核活动时段、窗口时段和发布状态，重放与管理者没有例外", async () => {
  const room = await opened({
    opens_at: new Date(opensAt + 1).toISOString(),
    closes_at: new Date(opensAt + 3).toISOString(),
  });
  const token = randomUUID();
  const send = () => room.submit(owner, values, token);
  expect(await room.data()).toEqual(unavailable);
  await expect(send()).rejects.toMatchObject({ code: "forbidden" });
  room.time.millis++;
  await send();
  const record = (await room.data(owner)).mine[0]!.id;
  room.time.millis += 2;
  expect(await room.data(owner)).toEqual(unavailable);
  await expect(send()).rejects.toMatchObject({ code: "forbidden" });
  await expect(room.withdraw(record, owner)).rejects.toMatchObject({ code: "forbidden" });
  room.time.millis = opensAt + 1;
  room.gate.status = "draft";
  expect(await room.data(owner)).toEqual(unavailable);
  await expect(send()).rejects.toMatchObject({ code: "not_found" });
  room.gate.status = "published";
  room.gate.ends_at = new Date(room.time.millis).toISOString();
  expect(await room.data(owner)).toEqual(unavailable);
  await expect(send()).rejects.toMatchObject({ code: "conflict" });
});

it("主办撤销后不给窗口记录，不能重放旧版本或通过同号新版说明找回旧数据", async () => {
  const room = await opened();
  await room.submit();
  const { id, board, service } = room;
  await service.update(owner, id, board, { version: 1, open: false, config: {} });
  expect(await room.data()).toEqual(unavailable);
  await expect(service.update(owner, id, board, { version: 2, open: true })).rejects.toMatchObject({
    code: "forbidden",
  });
  await service.update(owner, id, board, { version: 2, open: true, config });
  await expect(room.submit()).rejects.toMatchObject({ code: "conflict" });
  const [row] = await db.select().from(activities).where(eq(activities.id, board));
  const old = {
    ...(row!.state as object),
    origin: { activityId: board, ...approval, digest: "0".repeat(64) },
  };
  await db.update(activities).set({ state: old }).where(eq(activities.id, board));
  expect(await room.data()).toEqual(unavailable);
  await service.update(owner, id, board, { version: 3, open: false, config: {} });
  await expect(
    service.update(owner, id, board, { version: 4, open: true, config }),
  ).rejects.toMatchObject({ code: "conflict" });
});

it("复制不复制授权、时间、数据和回执，注销清除原实例本人的数据", async () => {
  const room = await opened({ closes_at: new Date(endsAt).toISOString() });
  await room.submit();
  await room.submit(peer, { note: "做个小纸船" });
  const record = (await room.data()).mine[0]!.id;
  const [copy] = await db.transaction((tx) => copyRows(tx, room.id, randomUUID()));
  expect(copy).toMatchObject({
    open: false,
    config: { opens_at: null, closes_at: null },
    state: { rows: [], sealed: false },
    version: 0,
  });
  expect(copy!.config).not.toHaveProperty("window_approval");
  expect(JSON.stringify(copy)).not.toContain(record);
  await db.transaction((tx) => eraseActivityData(tx, guest));
  expect((await room.data()).mine).toEqual([]);
  expect((await room.data(peer)).mine).toHaveLength(1);
  const rows = await db
    .select()
    .from(activityActions)
    .where(eq(activityActions.activityId, room.board));
  expect(rows.map((row) => row.actorId)).toEqual([peer]);
});

it("首页不暴露记录，主办和现场人员也须按真实职责编号复验，平台停用即收回入口", async () => {
  const room = await opened({ icon: "M3 4h7v8z" });
  const cards = createActivityCards(
    db,
    room.signups,
    { gates: async () => room.gates },
    () => new Date(room.time.millis),
  );
  const home = async (user_id: string) =>
    ActivityHomeModule.parse((await cards.home({ event_id: room.id, user_id })).modules[0]);
  for (const by of [owner, admin, staff, guest])
    expect(await home(by)).toMatchObject({ status: "available", actions: ["view", "submit"] });
  await room.submit();
  expect(await home(guest)).toMatchObject({ status: "completed", actions: ["view"] });
  expect(JSON.stringify(await home(guest))).not.toContain(values.note);
  vi.stubEnv(allowlist, "");
  expect(await home(guest)).toMatchObject({ status: "closed", actions: [] });
});

it("以锁内最新场次复核发布与截止，确认失败不阻断其他板块", async () => {
  const room = await opened();
  await room.schedule([drawing]);
  const lockedGate = vi.fn(async () => ({ ...room.gate, status: "draft" as const }));
  const service = createActivityService(
    db,
    () => new Date(room.time.millis),
    async () => new Map(),
    room.signups,
    { gates: async () => room.gates, lockedGate },
  );
  const { items } = await service.list(guest, room.id);
  expect(lockedGate).toHaveBeenCalledTimes(1);
  expect(items.find((item) => item.id === room.board)?.data).toEqual(unavailable);
  expect(items.find((item) => item.kind === "schedule")?.open).toBe(true);
  await expect(
    service.act(guest, room.id, room.board, {
      action: "submit",
      request_id: randomUUID(),
      input: { ...room.proof(), values },
    }),
  ).rejects.toMatchObject({ code: "not_found" });
});

it("首页快照仍在时段内，锁内复核已到窗口或活动截止点则不再暴露入口", async () => {
  const room = await opened({ closes_at: new Date(opensAt + 1).toISOString() });
  const home = async (start: number, stop: number) => {
    const clock = vi.fn(() => new Date(stop)).mockReturnValueOnce(new Date(start));
    const cards = createActivityCards(db, room.signups, { gates: async () => room.gates }, clock);
    const snapshot = await cards.home({ event_id: room.id, user_id: guest });
    expect(snapshot.as_of).toBe(new Date(start).toISOString());
    expect(snapshot.ended).toBe(false);
    expect(snapshot.modules[0]).toMatchObject({ status: "closed", actions: [] });
    expect(clock).toHaveBeenCalledTimes(2);
  };
  await home(opensAt, opensAt + 1);
  await room.service.update(owner, room.id, room.board, { version: 1, config });
  await home(endsAt - 1, endsAt);
});
