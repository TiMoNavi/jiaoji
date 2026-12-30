import { randomUUID } from "node:crypto";
import { outbox, type Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { AdmissionDecision, NotificationRequest, type EventGate } from "@jiaoji/schema";
import { createApp } from "@jiaoji/server";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { z } from "zod";
import { createSignupModule } from "../src";
import { createSignupApi } from "../src/public";

let database: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
const host = randomUUID();
const first = randomUUID();
const second = randomUUID();
const third = randomUUID();
const origin = "https://paper.invalid";
const scheduled = z.object({ decision: AdmissionDecision });

beforeAll(async () => {
  database = await createTestDb();
  db = database.db as unknown as Db;
}, 60_000);
afterAll(async () => database?.pg.close());

function workshop(policy: string): EventGate {
  return {
    id: randomUUID(),
    title: "纸艺工作坊",
    status: "published",
    invite_code: "FOLD23",
    join_policy: policy,
    people_visibility: "members",
    registration_paused: false,
    join_deadline: null,
    ends_at: null,
    time_pending: true,
    capacity: 1,
    created_at: "2030-03-10T00:00:00Z",
  };
}

async function notices(id: string) {
  const rows = await db
    .select()
    .from(outbox)
    .where(and(eq(outbox.key, id), eq(outbox.topic, "notification.requested")))
    .orderBy(outbox.id);
  return rows.map((row) => NotificationRequest.parse(row.payload));
}

function cards(ids: string[], deleting: boolean) {
  return Promise.resolve(
    new Map(
      ids.map((id) => [
        id,
        {
          id,
          displayName: "小纸",
          handle: null,
          avatarUpdatedAt: null,
          status: deleting && id === host ? "deleting" : "active",
        },
      ]),
    ),
  );
}

async function setup(policy = "open") {
  const gate = workshop(policy);
  const { id } = gate;
  let now = Date.parse(gate.created_at);
  const owner = { deleting: false };
  const eligibleUsers = vi.fn(async (_tx: unknown, _id: string, ids: string[]) => ids);
  const restart = () =>
    createSignupModule(db, async () => host, origin, {
      events: { gates: async () => ({ events: [gate] }), lockedGate: async () => gate },
      rosters: { eligibleUsers },
      cards: (ids) => cards(ids, owner.deleting),
      clock: () => new Date(now),
    });
  const { register, service } = restart();
  const api = createSignupApi(service);
  const { app } = createApp([register]);
  const patch = (target: string, body: unknown) =>
    app.request(`/api/events/${id}/members/${target}`, {
      method: "PATCH",
      headers: { origin },
      body: JSON.stringify(body),
    });
  await service.found(id, host);
  return {
    id,
    gate,
    owner,
    service,
    api,
    restart,
    eligibleUsers,
    patch,
    join: (user: string) => service.join(user, "FOLD23"),
    state: async (user: string) => (await service.membership(id, user))?.state,
    advance: (ms = 5000) => {
      now += ms;
    },
    fill: () => db.transaction((tx) => api.fillWaitlist(tx, gate)),
  };
}

it("默认满员进入候补，重复报名不换位，退出重报排在最后。只递补和通知一个人", async () => {
  const { id, join, state, service } = await setup();
  expect(await join(first)).toEqual({ state: "active" });
  expect(await join(second)).toEqual({ state: "waitlisted" });
  await join(third);
  await join(second);
  const queue = async () =>
    (await service.members(host, id)).filter((row) => row.waitlisted_at).map((row) => row.user_id);
  expect(await queue()).toEqual([second, third]);
  expect(await service.counts([id])).toEqual([
    { event_id: id, active: 1, pending: 0, waitlisted: 2 },
  ]);
  await service.leave(second, id);
  await join(second);
  expect(await queue()).toEqual([third, second]);
  await service.leave(first, id);
  await service.leave(first, id);
  expect(await state(third)).toBe("active");
  expect(await state(second)).toBe("waitlisted");
  expect(await notices(id)).toEqual([
    expect.objectContaining({
      kind: "waitlist_promoted",
      recipient_ids: [third],
      version: 1,
      target_id: id,
    }),
  ]);
});

it("增额递补重查必答题，失败整体回滚。停止新候补仍保留原队列，取消上限补齐余下人员", async () => {
  const { id, join, gate, state, fill, eligibleUsers } = await setup();
  for (const user of [first, second, third]) await join(user);
  gate.waitlist_enabled = false;
  await expect(join(randomUUID())).rejects.toThrow("名额已满");
  gate.capacity = 2;
  eligibleUsers.mockRejectedValueOnce(new Error("暂时无法查询"));
  await expect(fill()).rejects.toMatchObject({ code: "unavailable" });
  expect(await state(second)).toBe("waitlisted");
  expect(await notices(id)).toEqual([]);
  eligibleUsers.mockResolvedValueOnce([third]);
  await fill();
  expect(await state(third)).toBe("active");
  expect(await state(second)).toBe("waitlisted");
  gate.capacity = null;
  await fill();
  await fill();
  expect(await state(second)).toBe("active");
  expect((await notices(id)).map((row) => row.recipient_ids)).toEqual([[third], [second]]);
});

it.each(["开始时刻", "手动推进"])(
  "%s 后只允许主办方手动递补，不能超额或在结束、停办后放人",
  async (when) => {
    const { gate, id, join, state, service, patch } = await setup();
    await join(first);
    await join(second);
    gate.time_pending = false;
    if (when === "开始时刻") gate.starts_at = gate.created_at;
    else gate.untimed = true;
    expect((await patch(second, { action: "promote" })).status).toBe(409);
    await service.leave(first, id);
    expect(await state(second)).toBe("waitlisted");
    await expect(
      service.requestAction({ by: first, eventId: id, ids: [second], action: "promote" }),
    ).rejects.toMatchObject({ code: "not_found" });
    gate.admissions_closed = true;
    expect((await patch(second, { action: "promote" })).status).toBe(409);
    gate.admissions_closed = false;
    expect((await patch(second, { action: "promote" })).status).toBe(204);
    expect((await patch(second, { action: "promote" })).status).toBe(204);
    expect(await state(second)).toBe("active");
    expect(await notices(id)).toHaveLength(1);
    await join(third);
    await service.leave(second, id);
    gate.ends_at = gate.created_at;
    expect((await patch(third, { action: "promote" })).status).toBe(410);
  },
);

it("审批改为开放在同一事务按申请顺序排队，名单直通可超额，重试不会再通知", async () => {
  const { id, gate, service, join, state, fill } = await setup("approval");
  for (const user of [first, second, third]) await join(user);
  gate.join_policy = "open";
  await fill();
  await fill();
  expect(await state(first)).toBe("active");
  expect(await state(second)).toBe("waitlisted");
  const queue = (await service.members(host, id)).filter((row) => row.state === "waitlisted");
  expect(queue.map((row) => row.user_id)).toEqual([second, third]);
  gate.registration_paused = true;
  await service.admit(third, id, ["guest"]);
  await service.admit(third, id, ["guest"]);
  expect(await state(third)).toBe("active");
  expect(await state(second)).toBe("waitlisted");
  expect((await notices(id)).filter((row) => row.kind === "waitlist_promoted")).toHaveLength(1);
});

it("审核、移出撤销不改资格、不发通知，原操作编号不能撤销下一次决定", async () => {
  const { service, id, join, patch, state, advance } = await setup("approval");
  await join(first);
  for (const action of ["approve", "reject", "remove"]) {
    const response = await patch(first, { action, undoable: true });
    expect(response.status).toBe(202);
    const decision = scheduled.parse(await response.json()).decision;
    expect(
      (await service.members(host, id)).find((row) => row.user_id === first)?.pending_decision,
    ).toEqual(decision);
    advance(4999);
    await service.finishReviews();
    expect(await state(first)).toBe("pending");
    const undo = { action: "undo", decision_id: decision.id };
    expect((await patch(first, undo)).status).toBe(204);
    expect((await patch(first, undo)).status).toBe(409);
    advance();
    await service.finishReviews();
  }
  expect(await notices(id)).toEqual([]);
  expect(await state(first)).toBe("pending");
});

it("同一批审核重发不延期，服务重启后按原申请顺序放行，满员转候补。重跑不重复通知", async () => {
  const { id, service, restart, join, patch, state, advance } = await setup("approval");
  for (const user of [first, second, third]) await join(user);
  const approve = () => patch("batch", { action: "approve", user_ids: [third, second, first] });
  const decision = scheduled.parse(await (await approve()).json()).decision;
  advance(1000);
  expect(scheduled.parse(await (await approve()).json()).decision).toEqual(decision);
  await service.finishReviews();
  expect(await notices(id)).toEqual([]);
  advance(4000);
  expect((await patch("batch", { action: "undo", decision_id: decision.id })).status).toBe(409);
  await restart().service.finishReviews();
  await service.finishReviews();
  expect(await state(first)).toBe("active");
  expect(await state(second)).toBe("waitlisted");
  expect(await state(third)).toBe("waitlisted");
  expect((await notices(id)).flatMap((row) => row.recipient_ids)).toHaveLength(3);
  await patch(first, { action: "remove", undoable: true });
  advance(4999);
  await service.finishReviews();
  expect(await state(first)).toBe("active");
  advance(1);
  await service.finishReviews();
  expect(await state(second)).toBe("active");
  expect(await state(third)).toBe("waitlisted");
  expect((await notices(id)).at(-1)).toMatchObject({
    kind: "waitlist_promoted",
    recipient_ids: [second],
    version: 2,
  });
});

it("撤权或关闭候补且名额已被占用时，已排定的审核失效", async () => {
  const { id, gate, service, join, state, advance } = await setup("approval");
  gate.capacity = 2;
  gate.waitlist_enabled = false;
  await service.admit(first, id, []);
  await service.setDuties(host, id, first, ["admin"]);
  await join(second);
  const approve = (by: string) =>
    service.requestAction({
      by,
      eventId: id,
      ids: [second],
      action: "approve",
      undoable: true,
    });
  await approve(first);
  await service.setDuties(host, id, first, []);
  advance();
  await service.finishReviews();
  expect(await state(second)).toBe("pending");
  await approve(host);
  await service.admit(third, id, []);
  advance();
  await service.finishReviews();
  expect(await state(second)).toBe("pending");
  expect(await notices(id)).toEqual([]);
  await expect(approve(host)).rejects.toThrow("名额已满");
});

it("取消后冻结名单和职责，失去同场及参加资格，创建者能查完整名单和原记录", async () => {
  const { id, service, api, gate, join, patch, state, advance } = await setup();
  await join(first);
  await service.setDuties(host, id, first, ["admin"]);
  await join(second);
  gate.join_policy = "approval";
  await join(third);
  await patch(third, { action: "approve", undoable: true });
  expect(await db.transaction((tx) => api.noticeMembers(tx, id, false))).toEqual([first]);
  expect(await db.transaction((tx) => api.noticeMembers(tx, id, true))).toEqual(
    [first, second, third].sort(),
  );
  gate.status = "cancelled";
  advance();
  await service.finishReviews();
  expect(await state(third)).toBe("pending");
  expect(await service.activeIds(id)).toEqual([]);
  expect(await service.sharedEvent(first, host)).toBeNull();
  expect(await service.members(host, id)).toHaveLength(4);
  expect((await service.report(id)).members).toHaveLength(4);
  await expect(service.members(first, id)).rejects.toMatchObject({ code: "not_found" });
  await expect(service.leave(first, id)).rejects.toMatchObject({ code: "not_found" });
  await expect(service.setDuties(host, id, first, [])).rejects.toMatchObject({ code: "not_found" });
  await expect(service.admit(third, id, [])).rejects.toMatchObject({ code: "not_found" });
  for (const action of ["reject", "remove"])
    expect((await patch(third, { action })).status).toBe(404);
  expect(await notices(id)).toEqual([]);
});

it.each([true, false])(
  "移出审核中的队首暂留席位，撤销 %s 时正确递补，普通人和手动操作都不能插队",
  async (undo) => {
    const { id, service, join, patch, advance, state } = await setup();
    for (const user of [first, second, third]) await join(user);
    const res = await patch(second, { action: "remove", undoable: true });
    const decision = scheduled.parse(await res.json()).decision;
    await service.leave(first, id);
    expect(await state(third)).toBe("waitlisted");
    expect(await join(randomUUID())).toEqual({ state: "waitlisted" });
    expect((await patch(third, { action: "promote" })).status).toBe(409);
    expect(await notices(id)).toEqual([]);
    if (undo)
      expect((await patch(second, { action: "undo", decision_id: decision.id })).status).toBe(204);
    advance();
    await service.finishReviews();
    expect(await state(second)).toBe(undo ? "active" : "removed");
    expect(await state(third)).toBe(undo ? "waitlisted" : "active");
    expect((await notices(id)).map((row) => row.kind)).toEqual(
      undo ? ["waitlist_promoted"] : ["approval", "waitlist_promoted"],
    );
  },
);

it("重试批量移出不再发通知，单人操作不能撤回别人所在的整批", async () => {
  const { id, service, join, patch, advance } = await setup();
  await join(first);
  await join(second);
  const request = { action: "remove", user_ids: [first, second] };
  const decision = scheduled.parse(await (await patch("batch", request)).json()).decision;
  expect((await patch(first, { action: "remove", undoable: true })).status).toBe(409);
  expect((await patch(first, { action: "undo", decision_id: decision.id })).status).toBe(409);
  advance();
  await service.finishReviews();
  expect((await patch("batch", request)).status).toBe(204);
  advance();
  await service.finishReviews();
  expect((await notices(id)).flatMap((row) => row.recipient_ids).sort()).toEqual(
    [first, second].sort(),
  );
});

it("注销的两个消费组重试后只补一席，创建者注销中没有收到清理消息时也不能补", async () => {
  const { id, service, join, state, owner } = await setup();
  const leaving = randomUUID();
  await join(leaving);
  await join(second);
  await join(third);
  await db.transaction((tx) => service.eraseParticipant(tx, leaving, true));
  await db.transaction((tx) => service.eraseParticipant(tx, leaving));
  expect(await state(second)).toBe("active");
  owner.deleting = true;
  await service.leave(second, id);
  expect(await state(third)).toBe("waitlisted");
  expect(await notices(id)).toHaveLength(1);
});

it("审核生效时先补原队列且关闭了新候补，不会整场反复回滚", async () => {
  const { id, service, join, state, gate, advance, patch } = await setup();
  await join(first);
  await join(second);
  gate.join_policy = "approval";
  await join(third);
  gate.starts_at = gate.created_at;
  await service.leave(first, id);
  gate.starts_at = "2030-03-11T00:00:00Z";
  gate.waitlist_enabled = false;
  await patch(third, { action: "approve", undoable: true });
  advance();
  await service.finishReviews();
  expect(await service.finishReviews()).toBe(0);
  expect(await state(second)).toBe("active");
  expect(await state(third)).toBe("pending");
  expect(await notices(id)).toHaveLength(1);
});
