import { outbox, type Db } from "@jiaoji/db";
import { eq, inArray } from "drizzle-orm";
import { events } from "../src/db";
import { createTestDb } from "@jiaoji/db/testing";
import { EVENT_INTERNAL } from "@jiaoji/schema";
import { afterAll, beforeAll, it, expect, vi } from "vitest";
import { eventOptions } from "../src/main";
import { createEventApi, eraseEventContent } from "../src/public";
import { admin, owner, peer, phaseServer } from "./fixtures/phase-app";
import { riverStudio, times } from "./fixtures/phase-samples";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(async () => memory?.pg.close());

const valid = { configured: true, admits: true, ready: true };

function studio() {
  let time = Date.parse(times.before);
  const enrollment = vi.fn(async () => valid);
  let pending = 0;
  const server = phaseServer(db, () => new Date(time), {
    rosters: { enrollment },
    counts: async ({ event_ids }) => ({
      items: event_ids.map((event_id) => ({ event_id, active: 1, pending })),
    }),
  });
  const { service } = server;
  return {
    api: createEventApi(service),
    enrollment,
    service,
    wait: (ms: number) => {
      time += ms;
    },
    setPending: (n: number) => {
      pending = n;
    },
    create: (join_policy: "open" | "roster" | "approval" = "roster") =>
      service.create(owner, { ...riverStudio, join_policy }),
    publish: (id: string) => service.publish(owner, id),
    switchToRoster: (id: string) => service.update(owner, id, { join_policy: "roster" }),
  };
}

it("仅名单可先建草稿，没导入或没有可用核验方式时不能发邀请", async () => {
  const { enrollment, create, publish, api } = studio();
  const { id } = await create();
  const input = { event_id: id };
  expect((await api.brief(input)).event).toMatchObject({ status: "draft", join_policy: "roster" });
  for (const configured of [false, true]) {
    enrollment.mockResolvedValueOnce({ ...valid, configured, ready: false });
    await expect(publish(id)).rejects.toMatchObject({ code: "conflict" });
  }
  expect((await publish(id)).code).toBeTruthy();
  expect((await api.brief(input)).event).toMatchObject({
    status: "published",
    join_policy: "roster",
  });
  expect(enrollment).toHaveBeenCalledTimes(3);
});

function organizerCards() {
  const creator = {
    id: owner,
    status: "active",
    displayName: "纸艺主办",
    handle: null,
    avatarUpdatedAt: null,
  };
  const cards = vi.fn(
    async (ids: string[]) => new Map(ids.includes(owner) ? [[owner, creator]] : []),
  );
  return { creator, cards };
}

it("参加者助手只在普通报名和审核时看到已设名额，名单直通不受限", async () => {
  const { creator, cards } = organizerCards();
  const { service } = phaseServer(db, () => new Date(times.before), {
    cards,
    rosters: { enrollment: async () => valid },
  });
  const api = createEventApi(service);
  const { id } = await service.create(owner, {
    ...riverStudio,
    join_policy: "open",
    capacity: 20,
    people_visibility: "organizer",
  });
  const hosts = () => api.hosts({ event_id: id, user_id: peer });
  await service.publish(owner, id);
  expect((await hosts()).capacity).toBe(20);
  await service.update(owner, id, { join_policy: "roster" });
  expect(await hosts()).toMatchObject({ capacity: null, people: [], note: expect.any(String) });
  expect((await service.get(owner, id)).info.capacity).toBe(20);
  await service.update(owner, id, { people_visibility: "members" });
  expect(await hosts()).toMatchObject({
    capacity: null,
    people: [{ id: owner, name: creator.displayName }],
  });
  await service.update(owner, id, { join_policy: "approval" });
  expect((await hosts()).capacity).toBe(20);
  await service.update(owner, id, { capacity: null });
  expect((await hosts()).capacity).toBeNull();
});

it("仅填资料不能切仅名单，失败保留原设置", async () => {
  const { enrollment, create, switchToRoster, service, publish } = studio();
  const { id } = await create("open");
  enrollment.mockResolvedValue({ ...valid, admits: false });
  await expect(switchToRoster(id)).rejects.toMatchObject({ code: "conflict" });
  await publish(id);
  await expect(switchToRoster(id)).rejects.toMatchObject({ code: "conflict" });
  expect((await service.get(owner, id)).join_policy).toBe("open");
});

it("已发活动须先处理待审，入场规则变更前要查名单是否仍就绪", async () => {
  const { create, publish, switchToRoster, setPending, enrollment } = studio();
  const { id } = await create("approval");
  await publish(id);
  setPending(1);
  await expect(switchToRoster(id)).rejects.toMatchObject({ code: "conflict" });
  setPending(0);
  enrollment.mockResolvedValueOnce({ ...valid, ready: false });
  await expect(switchToRoster(id)).rejects.toMatchObject({ code: "conflict" });
  expect((await switchToRoster(id)).join_policy).toBe("roster");
});

it("草稿删除与解除对话关联通过同一事务中的事件衔接，已发布的活动没有删除事件", async () => {
  const { create, publish, service } = studio();
  const first = await create("open");
  const next = await create("open");
  const deleted = async (id: string) =>
    (await db.select().from(outbox).where(eq(outbox.key, id))).filter(
      (row) => row.topic === "event.deleted",
    );
  await publish(next.id);
  await expect(service.remove(owner, next.id)).rejects.toMatchObject({ code: "conflict" });
  expect(await deleted(next.id)).toEqual([]);
  await service.remove(owner, first.id);
  expect(await deleted(first.id)).toMatchObject([{ payload: { event_id: first.id } }]);
  await expect(service.remove(owner, first.id)).rejects.toMatchObject({ code: "not_found" });
  expect(await deleted(first.id)).toHaveLength(1);
});

it("发布在活动事务内核对名单，不使用预先取得的旧回复", async () => {
  const { enrollment, create, publish } = studio();
  const { id } = await create();
  enrollment.mockResolvedValueOnce({ ...valid, admits: false });
  await expect(publish(id)).rejects.toMatchObject({ code: "conflict" });
  expect(enrollment).toHaveBeenCalledWith(
    { event_id: id },
    expect.objectContaining({ select: expect.any(Function) }),
  );
  expect((await publish(id)).status).toBe("published");
});
it("名单服务暂不可用时仅名单不发布，其他活动照常", async () => {
  const { create, enrollment, publish } = studio();
  enrollment.mockRejectedValue(new Error("lost connection"));
  await expect(publish((await create()).id)).rejects.toMatchObject({ code: "unavailable" });
  expect((await publish((await create("open")).id)).status).toBe("published");
});

it("申请先入场后再改为仅名单，事务内读取待审批人数", async () => {
  const { create, publish, switchToRoster, setPending, enrollment } = studio();
  const { id } = await create("approval");
  await publish(id);
  enrollment.mockImplementationOnce(async () => {
    setPending(1);
    return valid;
  });
  await expect(switchToRoster(id)).rejects.toMatchObject({ code: "conflict" });
  setPending(0);
  expect((await switchToRoster(id)).join_policy).toBe("roster");
});

it("邀请码失效或规则变化后，首次读取的旧门槛不能用于写入", async () => {
  const { api, create, publish, service, switchToRoster } = studio();
  const { id } = await create("approval");
  const code = (await publish(id)).code!;
  await switchToRoster(id);
  const locked = () => db.transaction((tx) => api.lockedGate(tx, id, code));
  expect(await locked()).toMatchObject({ id, join_policy: "roster" });
  await service.resetCode(owner, id);
  await expect(locked()).rejects.toMatchObject({ code: "not_found" });
});

it("注销只暂停本人已发活动，另一位创建者的公开活动和本人的草稿不变也不广播", async () => {
  const { create, publish, api } = studio();
  const mine = await create("open");
  await publish(mine.id);
  const draft = await create("open");
  const other = phaseServer(db, () => new Date(times.before), {
    membership: async ({ event_id, user_id }) => ({
      member:
        user_id === admin
          ? { event_id, role: "organizer", state: "active", joined_at: null, duties: [] }
          : null,
    }),
  });
  const outside = await other.service.create(admin, { ...riverStudio, join_policy: "open" });
  await other.service.publish(admin, outside.id);
  const protectedIds = [draft.id, outside.id];
  const untouched = async () => ({
    rows: await db.select().from(events).where(inArray(events.id, protectedIds)).orderBy(events.id),
    notifications: await db
      .select()
      .from(outbox)
      .where(inArray(outbox.key, protectedIds))
      .orderBy(outbox.id),
  });
  const before = await untouched();
  expect(before.rows).toHaveLength(2);
  await db.transaction((tx) => eraseEventContent(tx, null, owner));
  expect(await untouched()).toEqual(before);
  expect((await api.gates({ event_ids: [mine.id] })).events[0]).toMatchObject({
    registration_paused: true,
    admissions_closed: true,
  });
});

it("因主办方注销暂停入场，只发送一次不含身份信息的设置变化提醒", async () => {
  const { create, publish } = studio();
  const { id } = await create("approval");
  await publish(id);
  const changes = async () => {
    const rows = await db.select().from(outbox).where(eq(outbox.key, id));
    return rows.filter((row) => row.topic === "event.settings.changed").map((row) => row.payload);
  };
  const before = await changes();
  await db.transaction(async (tx) => {
    await eraseEventContent(tx, null, owner);
    await eraseEventContent(tx, null, owner);
  });
  expect(await changes()).toEqual([...before, { event_id: id }]);
});

it("创建者注销后按码、按场次、名单核验和报名事务都须停止新入场，普通暂停可恢复", async () => {
  const { create, publish, api, service } = studio();
  const { id } = await create("approval");
  const code = (await publish(id)).code!;
  const read = async () =>
    EVENT_INTERNAL.gates.output.parse(await api.gates({ event_ids: [id] })).events[0];
  await service.update(admin, id, { registration_paused: true });
  expect(await read()).not.toMatchObject({ admissions_closed: true });
  await service.update(admin, id, { registration_paused: false });
  await eraseEventContent(db, null, admin);
  expect(await read()).toMatchObject({ registration_paused: false });
  await eraseEventContent(db, null, owner);
  await eraseEventContent(db, null, owner);
  const closed = { id, registration_paused: true, admissions_closed: true };
  expect(await read()).toMatchObject(closed);
  expect((await api.gates({ invite_code: code })).events[0]).toMatchObject(closed);
  expect(await db.transaction((tx) => api.lockedGate(tx, id, code))).toMatchObject(closed);
  const byId = EVENT_INTERNAL.brief.output.parse(await api.brief({ event_id: id }));
  expect(byId.event).toMatchObject({ id, admissions_closed: true });
  expect((await api.brief({ invite_code: code })).event).toMatchObject({
    id,
    admissions_closed: true,
  });
  const invite = (await api.invite({ code })).invite;
  expect(invite).toMatchObject({ registration: "paused" });
  expect(invite?.settings).not.toHaveProperty("admissions_closed");
});

it("创建者注销后仍能改公告，管理员不能重开报名或改直进放行待审", async () => {
  const { create, publish, service } = studio();
  const { id } = await create("approval");
  await publish(id);
  await eraseEventContent(db, null, owner);
  const closed = { code: "conflict", message: expect.stringContaining("停止") };
  await expect(service.update(admin, id, { registration_paused: false })).rejects.toMatchObject(
    closed,
  );
  await expect(service.update(admin, id, { join_policy: "open" })).rejects.toMatchObject(closed);
  const updated = await service.update(admin, id, {
    announcement: "改在河岸集合",
    settings: { album: { enabled: false } },
  });
  expect(updated).toMatchObject({
    announcement: "改在河岸集合",
    registration_paused: true,
    join_policy: "approval",
  });
  expect(updated.settings).not.toHaveProperty("admissions_closed");
  await expect(service.update(admin, id, { registration_paused: false })).rejects.toMatchObject(
    closed,
  );
});

it("名单和报名表复核旧暂停与未送达的注销，不牵连清理和导出", async () => {
  const { creator, cards } = organizerCards();
  const { service } = phaseServer(db, () => new Date(times.before), { cards });
  const api = createEventApi(service);
  const { id } = await service.create(owner, { ...riverStudio, join_policy: "approval" });
  const { code } = await service.publish(owner, id);
  const lookup = (query: { event_id?: string; invite_code?: string }) =>
    api.brief(EVENT_INTERNAL.brief.input.parse({ ...query, admission: true }));
  expect((await lookup({ event_id: id })).event).not.toMatchObject({ admissions_closed: true });
  creator.status = "deleting";
  expect((await lookup({ invite_code: code! })).event).toMatchObject({ admissions_closed: true });
  await service.update(admin, id, { registration_paused: true });
  expect((await lookup({ event_id: id })).event).toMatchObject({ admissions_closed: true });
  cards
    .mockClear()
    .mockResolvedValueOnce(new Map())
    .mockRejectedValue(new Error("模拟账号状态不可用"));
  expect((await api.brief({ event_id: id })).event).toMatchObject({ id });
  expect(cards).not.toHaveBeenCalled();
  await expect(lookup({ event_id: id })).rejects.toMatchObject({ code: "unavailable" });
  await expect(lookup({ invite_code: code! })).rejects.toMatchObject({ code: "unavailable" });
  await eraseEventContent(db, null, owner);
  expect((await lookup({ event_id: id })).event).toMatchObject({ admissions_closed: true });
  expect(cards).toHaveBeenCalledTimes(2);
});

it("生产入口未配共享限流时停止启动，即使事件消费关闭也不退回进程内限制", () => {
  expect(() => eventOptions({ EVENT_CONSUMERS_ENABLED: "0" })).toThrow("缺少 REDIS_URL");
});
