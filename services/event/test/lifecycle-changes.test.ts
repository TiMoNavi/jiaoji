import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { outbox, type Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { EVENT_INTERNAL, NotificationRequest, OwnedEvent, startingTemplates } from "@jiaoji/schema";
import { createEventApi, createEventChatApi } from "../src/public";
import type { EventSignups } from "../src/service";
import { admin, owner, peer, phaseServer } from "./fixtures/phase-app";
import { riverStudio, times } from "./fixtures/phase-samples";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
const pending = { title: "纸船交流", location: "地点待定", time_pending: true };
const approval = randomUUID(),
  waitlisted = randomUUID();

beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60000);
afterAll(async () => memory?.pg.close());

function fixture(at: string = times.before) {
  const account = {
    id: owner,
    status: "active",
    displayName: "主办人",
    handle: null,
    avatarUpdatedAt: null,
  };
  const cards = vi.fn(async () => new Map([[owner, account]]));
  const noticeMembers = vi.fn<NonNullable<EventSignups["noticeMembers"]>>(
    async (_tx, _id, include) => (include ? [peer, approval, waitlisted, peer] : [peer]),
  );
  const fillWaitlist = vi.fn<NonNullable<EventSignups["fillWaitlist"]>>(async () => {});
  const server = phaseServer(db, () => new Date(at), {
    cards,
    noticeMembers,
    fillWaitlist,
    counts: async ({ event_ids }) => ({
      items: event_ids.map((event_id) => ({ event_id, active: 1, pending: 1, waitlisted: 1 })),
    }),
  });
  const api = createEventApi(server.service, server.plaza);
  return { ...server, api, noticeMembers, fillWaitlist, account, cards };
}

async function messages(id: string, topic = "notification.requested") {
  const rows = await db
    .select()
    .from(outbox)
    .where(and(eq(outbox.key, id), eq(outbox.topic, topic)))
    .orderBy(outbox.id);
  return rows.map((row) => row.payload);
}

it("待定和手动、起止时刻互斥，不能将未填写时间的草稿发布", async () => {
  const { service } = fixture();
  for (const change of [{ untimed: true }, { starts_at: times.opens }, { ends_at: times.end }]) {
    await expect(service.create(owner, { ...pending, ...change })).rejects.toMatchObject({
      code: "validation_failed",
    });
  }
  const { id } = await service.create(owner, { ...pending, time_pending: false });
  await expect(service.publish(owner, id)).rejects.toMatchObject({ code: "validation_failed" });
  await service.update(owner, id, { time_pending: true });
  expect(await service.publish(owner, id)).toMatchObject({
    status: "published",
    info: { description: "", time_pending: true },
  });
  await expect(service.update(owner, id, { untimed: true })).rejects.toMatchObject({
    code: "validation_failed",
  });
});

it("旧场只有活动类别时不自动套上模板的分场签到要求", async () => {
  const { service } = fixture();
  const { id } = await service.create(owner, { ...pending, kind: "academic" });
  await service.publish(owner, id);
  expect(await service.gates({ event_ids: [id] })).toMatchObject([{ template_id: null }]);
});

const cases = startingTemplates.flatMap(({ id }) =>
  (["open", "approval", "roster"] as const).map((join_policy) => ({ id, join_policy })),
);

it.each(cases)(
  "模板 $id 按 $join_policy 报名，可不配板块发布，时间待定时不能进入现场",
  async (template) => {
    const status = { created: true, activities: [], issues: [] };
    const { service } = phaseServer(db, () => new Date(times.before), {
      activities: {
        applyPreset: async () => status,
        presetStatus: async () => {
          throw new Error("不应在发布时检查板块");
        },
        copyConfiguration: async () => status,
      },
      rosters: { enrollment: async () => ({ configured: true, admits: true, ready: true }) },
    });
    const { id } = await service.create(owner, {
      ...pending,
      template_id: template.id,
      join_policy: template.join_policy,
      request_id: randomUUID(),
    });
    expect((await service.publish(owner, id)).join_policy).toBe(template.join_policy);
    expect(await service.gates({ event_ids: [id] })).toMatchObject([{ template_id: template.id }]);
    const plan = await service.phases(peer, id);
    const phase = plan.phases.find((step) => step.period === "before");
    expect(plan.current_phase).toBe(phase?.id ?? null);
    expect(plan.next_at).toBeNull();
    expect(plan.phases.every((step) => !step.until && !step.starts_at)).toBe(true);
    expect(await service.memberHome(peer, id)).toMatchObject({
      info: pending,
      ended: false,
      current_phase: plan.current_phase,
      next_phase_at: null,
    });
    await expect(
      service.editPhases(owner, id, {
        revision: plan.revision,
        phase_id: plan.phases.at(-1)!.id,
      }),
    ).rejects.toMatchObject({ code: "conflict" });
  },
);

it("主办方在时间待定时改过步骤，定时后沿用名称和顺序自动推进", async () => {
  const { service, call } = fixture();
  const { id } = await service.create(owner, { ...pending, kind: "hackathon" });
  const { revision, time_zone, template_id, phases } = await service.phases(owner, id);
  phases[1]!.label = "分组搭船";
  expect(
    (await call(owner, "PUT", id + "/phases", { revision, time_zone, template_id, phases })).status,
  ).toBe(200);
  await service.publish(owner, id);
  await service.update(owner, id, {
    time_pending: false,
    starts_at: times.opens,
    ends_at: times.end,
  });
  const plan = await service.phases(peer, id);
  expect(plan.next_at).toBe(new Date(times.opens).toISOString());
  expect(plan.phases[1]).toMatchObject({ label: "分组搭船", starts_at: plan.next_at });
  const later = fixture(times.opens);
  expect((await later.service.memberHome(peer, id))?.current_phase).toBe(plan.phases[1]!.id);
});

it("待定改为手动时直接进入第一个现场步骤，不停在报名步骤", async () => {
  const { service } = fixture();
  const { id } = await service.create(owner, { ...pending, kind: "hackathon" });
  await service.publish(owner, id);
  await service.update(owner, id, { time_pending: false, untimed: true });
  const plan = await service.phases(peer, id);
  expect(plan.current_phase).toBe(plan.phases.find((step) => step.period === "live")!.id);
  expect(plan.next_at).toBeNull();
});

it("待定后同时确定时间地点和公告，等价时刻和重试不多发，重新改期再触发一次", async () => {
  const { service, noticeMembers, api } = fixture();
  const { id } = await service.create(owner, {
    ...riverStudio,
    ...pending,
    starts_at: null,
    ends_at: null,
  });
  await service.publish(owner, id);
  const edit = { ...riverStudio, time_pending: false, announcement: "场地已确定" };
  await Promise.all([service.update(admin, id, edit), service.update(owner, id, edit)]);
  await service.update(owner, id, { starts_at: times.opens, ends_at: times.end });
  const {
    events: [gate],
  } = await api.gates({ event_ids: [id] });
  expect(gate).toMatchObject({ time_pending: false, starts_at: times.opens, ends_at: times.end });
  expect((await service.phases(owner, id)).next_at).toBe(new Date(times.opens).toISOString());
  expect(noticeMembers).toHaveBeenCalledTimes(1);
  expect(noticeMembers).toHaveBeenCalledWith(expect.anything(), id, false);
  await service.update(owner, id, { location: "会场二楼" });
  await service.update(owner, id, { location: "会场二楼" });
  const first = { event_id: id, kind: "event_change" as const, target_id: id, version: 1 };
  expect(await messages(id)).toMatchObject([
    { ...first, recipient_ids: [peer] },
    { ...first, version: 2, recipient_ids: [peer] },
  ]);
  expect(await api.notificationTarget({ ...first, user_id: peer })).toEqual({ available: true });
});

it("改期同时触发时段变化只通知一次，旧版对话只在确认后发", async () => {
  const { service } = fixture(times.second);
  const { id } = await service.create(owner, pending);
  await service.publish(owner, id);
  const conversation = randomUUID();
  const proposed = await service.chat(owner, id, conversation, {
    propose: { starts_at: times.opens, ends_at: times.end, time_pending: false },
  });
  expect(await messages(id)).toEqual([]);
  const accept = () =>
    service.chat(owner, id, conversation, { id: proposed.pending!.id, apply: true });
  await accept();
  await expect(accept()).rejects.toMatchObject({ code: "conflict" });
  expect(await messages(id)).toMatchObject([{ kind: "event_change", version: 1 }]);
  expect(await messages(id, "event.phase.changed")).toMatchObject([{ silent: true }]);
});

it("只有创建者能确认取消，草稿不能取消，重复提交保留原原因，原链接和活动主页仍能看", async () => {
  const { service, call, api, noticeMembers } = fixture();
  const { id } = await service.create(owner, riverStudio);
  const cancel = (who: string, body: unknown) => call(who, "POST", id + "/cancel", body);
  const request = { confirm: true, reason: "  场地临时关闭  " };
  expect((await cancel(owner, request)).status).toBe(409);
  const { code } = await service.publish(owner, id);
  expect((await cancel(admin, request)).status).toBe(403);
  expect((await cancel(peer, request)).status).toBe(404);
  for (const body of [{}, { confirm: false }, { confirm: true, reason: "字".repeat(201) }])
    expect((await cancel(owner, body)).status).toBe(422);
  const saved = OwnedEvent.parse(await (await cancel(owner, request)).json());
  const change = {
    status: "cancelled",
    cancellation: { at: times.before, reason: "场地临时关闭" },
  };
  expect(saved).toMatchObject({ ...change, code, waitlisted_count: 1, pending_count: 1 });
  expect(await (await cancel(owner, { confirm: true })).json()).toEqual(saved);
  expect(noticeMembers).toHaveBeenCalledTimes(1);
  expect(noticeMembers).toHaveBeenCalledWith(expect.anything(), id, true);
  const target = { event_id: id, target_id: id, kind: "event_cancelled" as const, version: 1 };
  expect(await messages(id)).toMatchObject([
    { ...target, recipient_ids: [peer, approval, waitlisted] },
  ]);
  expect(await api.notificationTarget({ ...target, user_id: peer })).toEqual({ available: true });
  expect(
    EVENT_INTERNAL.invite.output.parse(await api.invite({ code: code! })).invite,
  ).toMatchObject({ ...change, registration: "closed" });
  expect(await service.memberHome(peer, id)).toMatchObject({
    ...change,
    ended: true,
    next_phase_at: null,
  });
});

it("原邀请码只可查看已取消的信息，报名查不到入口，内部接口关闭入场和找人", async () => {
  const { service } = fixture();
  const { id } = await service.create(owner, pending);
  const { code } = await service.publish(owner, id);
  await service.cancel(owner, id, { confirm: true });
  expect(await service.brief({ invite_code: code! })).toBeNull();
  expect(await service.gates({ invite_code: code! })).toEqual([]);
  expect(await service.gates({ event_ids: [id] })).toMatchObject([
    {
      status: "cancelled",
      admissions_closed: true,
      entrances: { people: false },
    },
  ]);
  expect(await service.context(id)).toBeNull();
});

it("取消后不能借用其他写入口恢复、改稿、改海报或切换步骤", async () => {
  const { service } = fixture();
  const { id } = await service.create(owner, riverStudio);
  await service.publish(owner, id);
  const chat = createEventChatApi(service);
  const conversation = randomUUID();
  const proposal = await service.chat(owner, id, conversation, { propose: { location: "二楼" } });
  await service.cancel(owner, id, { confirm: true });
  const plan = await service.phases(owner, id);
  for (const operation of [
    () => service.publish(owner, id),
    () => service.endNow(owner, id),
    () => service.resetCode(owner, id),
    () => service.remove(owner, id),
    () => service.update(admin, id, { title: "改不了" }),
    () => service.setPoster(owner, id, randomUUID()),
    () => service.editPhases(admin, id, { revision: plan.revision, phase_id: null }),
    () => chat.chatAccess({ user_id: owner, event_id: id }),
    () => service.chat(owner, id, conversation, { id: proposal.pending!.id, apply: true }),
  ])
    await expect(operation()).rejects.toMatchObject({ code: "conflict" });
});

it("增额、改成谁都能来及取消上限都在活动事务内递补，任一环节失败整笔回滚", async () => {
  const { service, fillWaitlist, noticeMembers } = fixture();
  const { id } = await service.create(owner, { ...pending, capacity: 2, join_policy: "approval" });
  await service.publish(owner, id);
  const edit = { capacity: 5, location: "河岸" };
  fillWaitlist.mockRejectedValueOnce(new Error("模拟递补失败"));
  await expect(service.update(owner, id, edit)).rejects.toThrow("模拟递补失败");
  expect(await messages(id)).toEqual([]);
  expect((await service.get(owner, id)).info).toMatchObject({ ...pending, capacity: 2 });
  await service.update(owner, id, edit);
  await service.update(owner, id, edit);
  expect(fillWaitlist.mock.calls[1]![0]).toBe(noticeMembers.mock.calls[1]![0]);
  expect(fillWaitlist.mock.calls[1]![1]).toMatchObject({ id, capacity: 5, waitlist_enabled: true });
  await service.update(owner, id, { join_policy: "open" });
  await service.update(owner, id, { capacity: null });
  expect(fillWaitlist.mock.calls.map((call) => call[2])).toEqual([false, false, true, false]);
  expect(fillWaitlist.mock.calls.at(-1)![1]).toMatchObject({
    id,
    capacity: null,
    waitlist_enabled: false,
  });
  noticeMembers.mockRejectedValueOnce(new Error("模拟取人失败"));
  await expect(service.cancel(owner, id, { confirm: true })).rejects.toThrow("模拟取人失败");
  expect((await service.get(owner, id)).status).toBe("published");
  expect(await messages(id)).toHaveLength(1);
});

it("旧暂停和注销清理延迟也不能递补，账号预核失败不影响其他设置，旧版对话同样复核", async () => {
  const { service, account, cards, fillWaitlist } = fixture();
  const { id } = await service.create(owner, {
    ...pending,
    join_policy: "approval",
    capacity: 2,
    registration_paused: true,
  });
  await service.publish(owner, id);
  const chat = randomUUID();
  const proposal = await service.chat(admin, id, chat, { propose: { capacity: 3 } });
  const confirm = () => service.chat(admin, id, chat, { id: proposal.pending!.id, apply: true });
  account.status = "deleting";
  const stopped = { code: "conflict", message: expect.stringContaining("停止") };
  await expect(service.update(admin, id, { join_policy: "open" })).rejects.toMatchObject(stopped);
  await expect(service.update(admin, id, { capacity: null })).rejects.toMatchObject(stopped);
  await expect(confirm()).rejects.toMatchObject(stopped);
  cards.mockRejectedValueOnce(new Error("暂时不可用"));
  await expect(service.update(admin, id, { capacity: 4 })).rejects.toMatchObject({
    code: "unavailable",
  });
  await service.update(admin, id, { announcement: "保持联系" });
  expect((await service.get(owner, id)).info.capacity).toBe(2);
  expect(fillWaitlist).not.toHaveBeenCalled();
  account.status = "active";
  await confirm();
  expect(fillWaitlist).toHaveBeenCalledTimes(1);
});

it("活动开场后空出的名额，在推迟开场或手动改回待定时重新递补，重试不再补", async () => {
  const { service, fillWaitlist } = fixture(times.second);
  const { id } = await service.create(owner, { ...riverStudio, capacity: 1 });
  await service.publish(owner, id);
  const changed = { starts_at: times.third };
  await service.update(owner, id, changed);
  await service.update(owner, id, changed);
  expect(fillWaitlist).toHaveBeenCalledTimes(1);
  expect(fillWaitlist.mock.calls[0]![1]).toMatchObject({ starts_at: times.third });
  await service.update(owner, id, { untimed: true, starts_at: null, ends_at: null });
  await service.update(owner, id, { untimed: false, time_pending: true });
  expect(fillWaitlist).toHaveBeenCalledTimes(2);
  expect(fillWaitlist.mock.calls[1]![1]).toMatchObject({
    time_pending: true,
    starts_at: null,
    untimed: false,
  });
});

it("主页公告发送时固定已入场者，后续递补不补发旧公告，无人时不入队", async () => {
  const { service, noticeMembers, fillWaitlist } = fixture();
  const { id } = await service.create(owner, { ...pending, capacity: 1 });
  await service.publish(owner, id);
  noticeMembers.mockResolvedValueOnce([]);
  await service.update(owner, id, { announcement: "活动介绍" });
  expect(await messages(id)).toEqual([]);
  const change = { capacity: 3, announcement: "集合提醒" };
  await service.update(owner, id, change);
  await service.update(owner, id, change);
  expect(noticeMembers).toHaveBeenCalledTimes(2);
  expect(noticeMembers.mock.calls[1]).toEqual([fillWaitlist.mock.calls[0]![0], id, false]);
  expect(noticeMembers.mock.invocationCallOrder[1]).toBeLessThan(
    fillWaitlist.mock.invocationCallOrder[0]!,
  );
  expect(await messages(id)).toMatchObject([
    { kind: "announcement", version: 2, recipient_ids: [peer] },
  ]);
});

it("报名和申请总人数过五千时去重后分批，每个收件人只出现一次", async () => {
  const { service, noticeMembers } = fixture();
  const { id } = await service.create(owner, pending);
  await service.publish(owner, id);
  const ids = Array.from({ length: 5001 }, () => randomUUID());
  noticeMembers.mockResolvedValueOnce([...ids, ...ids.slice(0, 2)]);
  await service.cancel(owner, id, { confirm: true });
  const batches = (await messages(id)).map((item) => NotificationRequest.parse(item).recipient_ids);
  expect(batches.map((batch) => batch.length).sort((a, b) => a - b)).toEqual([1, 5000]);
  expect(new Set(batches.flat())).toEqual(new Set(ids));
});
