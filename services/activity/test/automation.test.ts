import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import * as schema from "@jiaoji/schema";
import { createCreationDrafter } from "@jiaoji/server";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { copyRows } from "../src/copy/rows";
import { activities, activityActions, draftBudgets } from "../src/db";
import { presetRows } from "../src/presets/definitions";
import { createActivityApi } from "../src/public";
import { admin, conference, endsAt, guest, outsider, owner, staff } from "./fixtures/conference";

const kind = "field_notes";
let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;

beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60000);
afterAll(async () => memory?.pg.close());

function venue() {
  const room = conference(db);
  const { id, signups, service, time } = room;
  const lockedGate = vi.fn(async () => room.gate);
  const events = { gates: async () => room.gates, lockedGate };
  const clock = () => new Date(time.millis);
  const api = createActivityApi(db, signups, service.report, events, clock);
  const budget = () => db.select().from(draftBudgets).where(eq(draftBudgets.eventId, id));
  async function open(user_id = owner) {
    const item = await service.create(user_id, id, { kind, open: true });
    expect(item.open).toBe(false);
    const { version } = await service.update(user_id, id, item.id, { version: 0, open: true });
    return { event_id: id, activity_id: item.id, user_id, version, kind, charge: false };
  }
  async function check(input: schema.AutomationAccess) {
    const { revision } = await api.automationAccess(input);
    return { ...input, expected_revision: revision, charge: true };
  }
  return { ...room, api, lockedGate, open, check, budget, verify: api.automationAccess };
}

it("只生成一份仅供主办方笔记的起草说明，没有助手工具、通知或发布操作", () => {
  expect(schema.blockDefinition(kind)).toMatchObject({
    engine: "automation",
    automation: {
      operation: "summary",
      sources: ["organizer.notes"],
      actor: "organizer",
      audience: "organizer",
      maximumFen: 50,
      publish: "confirm",
    },
    pages: ["settings"],
    ai: [],
    actions: {},
    notifications: [],
    recommendation: [],
  });
  expect(schema.draftsFor("automation").filter((item) => item.id === kind)).toEqual([
    expect.objectContaining({ target: "prepare_summary", sources: ["idea"] }),
  ]);
  expect(schema.ACTIVITY_INTERNAL.automationAccess.retry).toBe(false);
});

it("手动添加、强制传开启、复制已开启的活动、未来预设都保持关闭", async () => {
  const { id, service, open, verify } = venue();
  const blank = await service.create(owner, id, { kind });
  expect(blank.open).toBe(false);
  const input = await open();
  await expect(verify({ ...input, activity_id: blank.id, version: 0 })).rejects.toThrow();
  const copies = await db.transaction((tx) => copyRows(tx, id, randomUUID()));
  expect(copies).toHaveLength(2);
  for (const row of copies)
    expect(row).toMatchObject({ open: false, state: {}, config: {}, version: 0 });
  const template = schema.eventTemplate(schema.defaultTemplateId);
  const preset = vi.spyOn(schema, "eventTemplate").mockReturnValueOnce({
    ...template,
    initial: [{ kind }],
  });
  try {
    expect(presetRows(randomUUID(), template.id)).toMatchObject([{ kind, open: false }]);
  } finally {
    preset.mockRestore();
  }
});

it("主办方和在任管理员只在后台看见，普通成员、工作人员、助手、所有首页均隐藏", async () => {
  const { service, open, id, api, schedule, notices } = venue();
  const target = await open(admin);
  const other = await schedule();
  const kinds = (items: { kind: string }[]) => items.map((row) => row.kind);
  for (const user of [owner, admin, guest, staff]) {
    const list = await service.list(user, id);
    const canManage = [owner, admin].includes(user);
    expect(kinds(list.items)).toEqual(canManage ? [kind, other.kind] : [other.kind]);
    expect(kinds((await service.list(user, id, "assistant")).items)).toEqual([other.kind]);
    const home = await api.home({ event_id: id, user_id: user });
    expect(home.modules.map((row) => row.activity_id)).toEqual([other.id]);
  }
  const enabled = (await api.enabledKinds({ event_id: id })).kinds;
  expect(enabled).not.toContain(kind);
  expect(enabled).toEqual([other.kind]);
  await expect(service.list(outsider, id)).rejects.toMatchObject({ code: "not_found" });
  expect(JSON.stringify(await service.report(owner, id))).not.toContain(target.activity_id);
  expect(await notices()).toEqual([]);
});

it("身份、场次、种类、实例、配置版本或说明版本不符，未先检查和非法参数均不预留", async () => {
  const { open, check, verify, budget, schedule, service, id } = venue();
  const first = await open();
  const reserved = await check(first);
  const other = await open();
  const regular = await schedule([]);
  const changed = [
    { user_id: guest },
    { user_id: staff },
    { user_id: outsider },
    { user_id: admin },
    { event_id: randomUUID() },
    { activity_id: randomUUID() },
    { kind: regular.kind },
    { activity_id: other.activity_id },
    { version: 0 },
    { expected_revision: "无效" },
    { expected_revision: undefined },
    { notes: "不允许保存" },
    { kind: regular.kind, activity_id: regular.id, version: regular.version },
  ];
  for (const patch of changed) await expect(verify({ ...reserved, ...patch })).rejects.toThrow();
  await expect(service.create(guest, id, { kind })).rejects.toMatchObject({ code: "forbidden" });
  await expect(
    service.update(staff, id, first.activity_id, { version: 1, open: false }),
  ).rejects.toMatchObject({ code: "forbidden" });
  await db.update(activities).set({ kindVersion: 99 }).where(eq(activities.id, first.activity_id));
  await expect(verify(first)).rejects.toThrow();
  await expect(verify(reserved)).rejects.toThrow();
  expect(await budget()).toEqual([]);
});

it("场次未发布、已结束或结束时间损坏均不能申请、预留和交付", async () => {
  const { open, check, verify, budget, gate, time, lockedGate } = venue();
  const input = await open();
  const charge = await check(input);
  const confirm = { ...charge, charge: false };
  for (const patch of [{ status: "draft" }, { ends_at: "未知" }, { id: randomUUID() }]) {
    for (const call of [input, charge, confirm]) {
      lockedGate.mockResolvedValueOnce({ ...gate, ...patch });
      await expect(verify(call)).rejects.toThrow();
    }
  }
  time.millis = endsAt;
  for (const call of [input, charge, confirm]) await expect(verify(call)).rejects.toThrow();
  expect(await budget()).toEqual([]);
});

it("锁内重新核实管理权和入场记录，退场再入也不能继续旧一轮", async () => {
  const { open, check, verify, budget, admissions, lockedGate, gate, signups } = venue();
  const initial = await open(admin);
  const charge = await check(initial);
  const standing = signups.standing;
  signups.standing = async (request, tx) => {
    if (!tx) return standing(request);
    return { standing: { role: "member", participant: true, onsite: true } };
  };
  await expect(verify(charge)).rejects.toMatchObject({ code: "forbidden" });
  signups.standing = standing;
  lockedGate.mockImplementationOnce(async () => {
    admissions.set(admin, randomUUID());
    return gate;
  });
  await expect(verify(charge)).rejects.toMatchObject({ code: "forbidden" });
  await expect(verify(charge)).rejects.toThrow();
  await expect(verify({ ...charge, charge: false })).rejects.toThrow();
  admissions.delete(admin);
  await expect(verify(initial)).rejects.toThrow();
  expect(await budget()).toEqual([]);
});

it("响应前关闭、重新开放或换人后拒绝原结果，不重复记费", async () => {
  const { open, check, verify, budget, id, service, members } = venue();
  const input = await open(admin);
  const charge = await check(input);
  await verify(charge);
  const confirm = { ...charge, charge: false };
  await service.update(owner, id, input.activity_id, { open: false, version: 1 });
  await expect(verify(confirm)).rejects.toThrow();
  await service.update(owner, id, input.activity_id, { open: true, version: 2 });
  await expect(verify(confirm)).rejects.toThrow();
  await expect(verify({ ...confirm, version: 3 })).rejects.toThrow();
  const fresh = await check({ ...input, version: 3 });
  members.delete(admin);
  await expect(verify({ ...fresh, charge: false })).rejects.toThrow();
  expect(await budget()).toEqual([{ eventId: id, kind, reservedFen: 10 }]);
});

it("多入口共用每场限额，最后一次同时申请只允许一个，删除重建也不能重置", async () => {
  const { open, check, verify, budget, id, service } = venue();
  const one = await check(await open());
  const two = await check(await open(admin));
  expect(await budget()).toEqual([]);
  for (const attempt of [one, two, one, two]) await verify(attempt);
  const attempts = Array.from({ length: 10 }, (_, index) => verify(index % 2 ? one : two));
  const outcomes = await Promise.allSettled(attempts);
  expect(outcomes.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  for (const result of outcomes)
    if (result.status === "rejected") expect(result.reason).toMatchObject({ code: "rate_limited" });
  for (const request of [one, two]) {
    const response = await verify({ ...request, charge: false });
    expect(response).toEqual({ revision: request.expected_revision });
    await service.remove(owner, id, request.activity_id);
    await expect(verify(request)).rejects.toThrow();
  }
  const fresh = await check(await open());
  await expect(verify(fresh)).rejects.toThrow(/额度/);
  expect(await budget()).toEqual([{ eventId: id, kind, reservedFen: 50 }]);
  const next = venue();
  await next.verify(await next.check(await next.open()));
  expect(await next.budget()).toMatchObject([{ reservedFen: 10 }]);
});

function testDrafter(summary: string) {
  const reply = (value: string) =>
    Response.json({
      choices: [{ message: { content: JSON.stringify({ summary: value }) } }],
    });
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(reply("已有十万人参加。"))
    .mockResolvedValueOnce(reply(summary));
  const compose = createCreationDrafter({
    fetch: request,
    model: "deepseek-flash",
    key: "",
    baseUrl: "https://example.invalid",
    onUsage: vi.fn(),
  });
  return { request, compose };
}

it("模型替身失败后重试，两次分别预留，只发送去除联系信息的笔记，不保存或发布", async () => {
  const room = venue();
  const charge = await room.check(await room.open());
  const { activity_id, version, event_id } = charge;
  const summary = "大家一起试搭了纸桥。";
  const secret = "paper@example.invalid";
  const { request, compose } = testDrafter(summary);
  const result = await compose(
    { id: kind, idea: summary + secret, event_id, activity_id, activity_version: version },
    { event_brief: "不应取用", linked_team: "队伍资料" },
    {
      beforeAttempt: async () => {
        await room.verify(charge);
        return async () => {};
      },
      afterAttempt: async () => {
        await room.verify({ ...charge, charge: false });
      },
    },
  );
  expect(result.fields.map((field) => field.value)).toEqual([summary]);
  expect(request).toHaveBeenCalledTimes(2);
  for (const [, options] of request.mock.calls) {
    const body = String(options?.body);
    expect(body).toContain(summary);
    for (const text of [secret, "不应取用", "队伍资料", owner, activity_id, event_id])
      expect(body).not.toContain(text);
  }
  expect(await room.budget()).toMatchObject([{ reservedFen: 20 }]);
  const [row] = await db.select().from(activities).where(eq(activities.id, activity_id));
  expect(row).toMatchObject({ config: {}, state: {} });
  expect(
    await db.select().from(activityActions).where(eq(activityActions.activityId, activity_id)),
  ).toEqual([]);
  expect(await room.notices()).toEqual([]);
});

it("不能借设置保存草稿，也没有发布、通知或调用模型的板块动作", async () => {
  const { open, id, act, service, notices, budget } = venue();
  const item = await open();
  const config = { notes: "手写笔记", summary: "总结原文" };
  await expect(
    service.update(owner, id, item.activity_id, { version: item.version, config }),
  ).rejects.toMatchObject({ code: "validation_failed" });
  for (const name of ["publish", "notify", "prepare_summary"])
    await expect(act(owner, item.activity_id, name, config)).rejects.toMatchObject({
      code: "not_found",
    });
  expect(await notices()).toEqual([]);
  expect(await budget()).toEqual([]);
});
