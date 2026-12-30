import { randomUUID } from "node:crypto";
import { outbox, type Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { SIGNUP_DIRECTORY, type EventGate } from "@jiaoji/schema";
import { createApp } from "@jiaoji/server";
import { permitted } from "@jiaoji/service-kit";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { eventMembers } from "../src/db";
import { createSignupModule } from "../src";
import { createSignupApi, eraseSignups, invalidateActivityAdmissions } from "../src/public";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(async () => memory?.pg.close());

const code = "FOLD23";
function published(): EventGate {
  return {
    id: randomUUID(),
    title: "纸艺工作坊",
    status: "published",
    invite_code: code,
    people_visibility: "members",
    join_policy: "open",
    registration_paused: false,
    join_deadline: null,
    ends_at: null,
    capacity: null,
    created_at: "2030-03-10T00:00:00Z",
  };
}

async function setup(clock?: () => Date) {
  const gate = published();
  const host = randomUUID(),
    guest = randomUUID(),
    waiting = randomUUID(),
    closed = randomUUID();
  const cards = vi.fn(
    async (ids: string[]) =>
      new Map(
        ids.map((id) => [
          id,
          {
            id,
            displayName: "纸桥",
            handle: null,
            avatarUpdatedAt: null,
            status: id === closed ? "deleted" : "active",
          },
        ]),
      ),
  );
  const module = createSignupModule(db, async () => host, "https://paper.invalid", {
    clock,
    events: { gates: async () => ({ events: [gate] }), lockedGate: vi.fn(async () => gate) },
    rosters: { eligibleUsers: async (_tx, _eventId, ids) => ids },
    cards,
  });
  await module.service.found(gate.id, host);
  await db.insert(eventMembers).values(
    [guest, waiting, closed].map((userId) => ({
      userId,
      eventId: gate.id,
      state: userId === waiting ? "pending" : "active",
    })),
  );
  const api = createSignupApi(module.service);
  const people = (user_id: string | null) => api.people({ code, user_id });
  const members = (user_id: string) => api.members({ event_id: gate.id, user_id });
  return { gate, host, guest, waiting, closed, cards, people, members, module };
}

it("活动范围先过滤候选，场外只标记候选范围供入口核对，未入场与注销者不进入活动名单", async () => {
  const { host, guest, waiting, people, cards, gate } = await setup();
  const hidden = { visible: false, insider: false, total: 2, items: [] };
  expect(await people(null)).toMatchObject(hidden);
  expect(await people(waiting)).toMatchObject(hidden);
  expect(cards).not.toHaveBeenCalled();
  const inside = SIGNUP_DIRECTORY.people.output.parse(await people(guest));
  expect(inside).toMatchObject({ visible: true, insider: true });
  expect(new Set(inside.items.map((row) => row.user_id))).toEqual(new Set([guest, host]));
  expect(JSON.stringify(inside)).not.toMatch(/has_profile|admission|duties/);
  gate.people_visibility = "public";
  expect(await people(null)).toEqual({ ...inside, visibility: "public", insider: false });
  gate.people_visibility = "organizer";
  expect(await people(guest)).toMatchObject({ visible: false, items: [] });
  expect(await people(host)).toMatchObject({ visible: true, insider: true, items: inside.items });
});

it("管理名单保留编号和待审批状态，仅主办方可读", async () => {
  const { host, guest, waiting, members } = await setup();
  await expect(members(guest)).rejects.toMatchObject({ code: "not_found" });
  const answer = SIGNUP_DIRECTORY.members.output.parse(await members(host));
  expect(answer.items).toContainEqual(
    expect.objectContaining({ user_id: waiting, state: "pending" }),
  );
  expect(JSON.stringify(answer)).not.toMatch(/has_profile|admission/);
});

it("读取姓名途中收起名单、退场或取消管理权限，不能交付原候选", async () => {
  const { gate, cards, guest, people, members } = await setup();
  const read = cards.getMockImplementation()!;
  cards.mockImplementationOnce(async (ids) => {
    gate.people_visibility = "organizer";
    return read(ids);
  });
  expect(await people(guest)).toMatchObject({ visible: false, items: [] });
  const update = (duties: string[]) =>
    db.update(eventMembers).set({ duties }).where(eq(eventMembers.userId, guest));
  await update(["admin"]);
  cards.mockImplementationOnce(async (ids) => {
    await update([]);
    return read(ids);
  });
  await expect(members(guest)).rejects.toMatchObject({ code: "not_found" });
  gate.people_visibility = "members";
  cards.mockImplementationOnce(async (ids) => {
    await db
      .update(eventMembers)
      .set({ state: "left", admissionId: randomUUID() })
      .where(eq(eventMembers.userId, guest));
    return read(ids);
  });
  await expect(people(guest)).rejects.toMatchObject({ code: "not_found" });
});

it("报名模块不再直接暴露候选读路由，仅具名入口可调用内部名单接口", async () => {
  const { module, gate } = await setup();
  const { app } = createApp([module.register]);
  expect((await app.request("/api/events/" + gate.id + "/members")).status).toBe(404);
  expect((await app.request("/api/invites/" + code + "/people")).status).toBe(404);
  for (const method of Object.keys(SIGNUP_DIRECTORY)) {
    expect(permitted("signup", "api", method)).toBe(true);
    for (const caller of ["event", "profile", "agent", "match", "contact"] as const)
      expect(permitted("signup", caller, method)).toBe(false);
  }
});

it("名单给在场者补职责和注销成员按场次刷新，重试或创建者保留记录不重复投递", async () => {
  const {
    module,
    gate: { id },
    guest,
    host,
  } = await setup();
  await db.transaction(async (tx) => {
    await module.service.admit(guest, id, ["staff"], tx);
    await module.service.admit(guest, id, ["staff"], tx);
    await eraseSignups(tx, guest);
    await eraseSignups(tx, guest);
    await eraseSignups(tx, host);
  });
  const effects = await db
    .select({ payload: outbox.payload })
    .from(outbox)
    .where(and(eq(outbox.key, id), eq(outbox.topic, "event.duties.changed")));
  expect(effects).toEqual([{ payload: { event_id: id } }, { payload: { event_id: id } }]);
});

it("职责变更只让管理页重新核权，失败和重复提交不再通知", async () => {
  const {
    module: { service },
    gate: { id: eventId },
    host,
    guest,
  } = await setup();
  await expect(service.setDuties(guest, eventId, guest, ["admin"])).rejects.toMatchObject({
    code: "not_found",
  });
  await service.setDuties(host, eventId, guest, ["admin"]);
  await service.setDuties(host, eventId, guest, ["admin"]);
  await service.setDuties(host, eventId, guest, []);
  const changes = await db
    .select({ payload: outbox.payload })
    .from(outbox)
    .where(and(eq(outbox.key, eventId), eq(outbox.topic, "event.duties.changed")));
  expect(changes).toEqual([{ payload: { event_id: eventId } }, { payload: { event_id: eventId } }]);
});

it("板块清理回滚会恢复原入场，提交后普通成员移除，主办关系留下但旧表单失效", async () => {
  const { module, gate, host, guest, closed } = await setup();
  const roster = () => module.service.roster(gate.id);
  const original = await roster();
  const hostEntry = original.find((row) => row.id === host)!;
  const remove = async (tx: Parameters<typeof invalidateActivityAdmissions>[0]) => {
    await invalidateActivityAdmissions(tx, guest);
    await invalidateActivityAdmissions(tx, host);
  };
  await expect(
    db.transaction(async (tx) => {
      await remove(tx);
      throw new Error("板块清理中止");
    }),
  ).rejects.toThrow("板块清理中止");
  expect(await roster()).toEqual(expect.arrayContaining(original));
  await db.transaction(remove);
  const remaining = await roster();
  expect(remaining).toHaveLength(original.length - 1);
  expect(remaining.find((row) => row.id === host)).toEqual({
    ...hostEntry,
    admission_id: expect.not.stringMatching(hostEntry.admission_id),
  });
  expect(remaining.find((row) => row.id === closed)).toEqual(
    original.find((row) => row.id === closed),
  );
  expect(remaining.some((row) => row.id === guest)).toBe(false);
});

it("普通审核、在场移出和暂无空位的候补撤销不等待远端账号服务", async () => {
  const { module, gate, host, guest, waiting, cards } = await setup();
  gate.capacity = 1;
  const { service } = module;
  async function undo(id: string, action: "reject" | "remove") {
    const decision = await service.requestAction({
      by: host,
      eventId: gate.id,
      ids: [id],
      action,
      undoable: true,
    });
    expect(decision).toBeDefined();
    await service.undo(host, gate.id, decision!.id, id);
  }
  await undo(waiting, "reject");
  await undo(guest, "remove");
  await db
    .update(eventMembers)
    .set({ state: "waitlisted", waitlistedAt: new Date() })
    .where(eq(eventMembers.userId, waiting));
  await undo(waiting, "remove");
  expect(cards).not.toHaveBeenCalled();
});
it("预核期间已经预约又撤销，迟到的同一次审核不重新预约", async () => {
  const { module, gate, host, waiting, cards } = await setup();
  const { service } = module;
  const read = cards.getMockImplementation()!;
  const schedule = () =>
    service.requestAction({
      by: host,
      eventId: gate.id,
      ids: [waiting],
      action: "approve",
      undoable: true,
    });
  cards.mockImplementationOnce(async (ids) => {
    const booked = await schedule();
    await service.undo(host, gate.id, booked!.id, waiting);
    return read(ids);
  });
  await expect(schedule()).rejects.toMatchObject({ code: "conflict" });
  const [applicant] = await db.select().from(eventMembers).where(eq(eventMembers.userId, waiting));
  expect(applicant).toMatchObject({ state: "pending", pendingDecision: null });
});

async function heldSeat() {
  let now = Date.now();
  const { module, gate, host, waiting, cards } = await setup(() => new Date(now));
  const { service } = module;
  gate.capacity = 3;
  await db
    .update(eventMembers)
    .set({ state: "waitlisted", waitlistedAt: new Date() })
    .where(eq(eventMembers.userId, waiting));
  const decision = await service.requestAction({
    eventId: gate.id,
    by: host,
    ids: [waiting],
    action: "remove",
    undoable: true,
  });
  return {
    gate,
    cards,
    waiting,
    host,
    service,
    advance: () => {
      now += 6500;
    },
    undo: () => service.undo(host, gate.id, decision!.id, waiting),
    person: async () =>
      (await db.select().from(eventMembers).where(eq(eventMembers.userId, waiting)))[0],
    notices: () =>
      db
        .select({ payload: outbox.payload })
        .from(outbox)
        .where(and(eq(outbox.key, gate.id), eq(outbox.topic, "notification.requested"))),
  };
}

it("队首移出撤销先提交，核对创建者超过五秒仍能按原顺位补进来", async () => {
  const { cards, waiting, service, advance, undo, person, notices } = await heldSeat();
  const read = cards.getMockImplementation()!;
  cards.mockImplementationOnce(async (ids) => {
    advance();
    return read(ids);
  });
  await undo();
  expect(cards).toHaveBeenCalledOnce();
  await service.finishReviews();
  expect(await person()).toMatchObject({ state: "active", pendingDecision: null });
  expect(await notices()).toMatchObject([
    { payload: { kind: "waitlist_promoted", recipient_ids: [waiting] } },
  ]);
});

it("补位预核超时不影响撤销，普通职责变更不放人，重放专用刷新消息只递补一次", async () => {
  const { gate, cards, service, advance, undo, person, notices } = await heldSeat();
  cards.mockRejectedValueOnce(new Error("超时"));
  await undo();
  advance();
  await service.finishReviews();
  expect(await person()).toMatchObject({ state: "waitlisted", pendingDecision: null });
  expect(await notices()).toEqual([]);
  const messages = await db
    .select({ key: outbox.key, payload: outbox.payload })
    .from(outbox)
    .where(eq(outbox.topic, "event.duties.changed"));
  const related = messages.filter(
    (row) => (row.payload as { event_id: string }).event_id === gate.id,
  );
  expect(related).toHaveLength(3);
  expect(related.filter((row) => row.key === gate.id)).toHaveLength(2);
  const key = related.find((row) => row.key !== gate.id)!.key;
  const retry = (marker: string) =>
    db.transaction((tx) => service.resumeWaitlist(tx, gate.id, marker, async () => gate));
  await retry(gate.id);
  expect(cards).toHaveBeenCalledOnce();
  expect(await person()).toMatchObject({ state: "waitlisted" });
  await retry(key);
  await retry(key);
  expect(cards).toHaveBeenCalledTimes(2);
  expect(await person()).toMatchObject({ state: "active" });
  expect(await notices()).toHaveLength(1);
});

it("撤销后仍在核对创建者，后面的候补和被移出者都不能抢走已轮到的空位", async () => {
  const { gate, cards, host, service, undo, person, notices } = await heldSeat();
  const later = randomUUID();
  const removed = randomUUID();
  await db.insert(eventMembers).values([
    {
      userId: later,
      eventId: gate.id,
      state: "waitlisted",
      waitlistedAt: new Date(Date.now() + 1000),
    },
    { userId: removed, eventId: gate.id, state: "removed" },
  ]);
  const read = cards.getMockImplementation()!;
  const attempts: PromiseSettledResult<unknown>[] = [];
  cards.mockImplementationOnce(async (ids) => {
    attempts.push(
      ...(await Promise.allSettled([
        service.requestAction({ by: host, eventId: gate.id, ids: [later], action: "promote" }),
        service.setMember(host, gate.id, removed, "approve"),
      ])),
    );
    return read(ids);
  });
  await undo();
  expect(attempts).toMatchObject([
    { status: "rejected", reason: { code: "conflict" } },
    { status: "rejected", reason: { code: "conflict" } },
  ]);
  expect(await person()).toMatchObject({ state: "active" });
  expect(await notices()).toHaveLength(1);
});

it("仍在撤销期的审核会拦住改为直接报名，撤销后再改能放行原申请", async () => {
  const {
    gate,
    host,
    waiting,
    module: { service },
  } = await setup();
  gate.join_policy = "approval";
  const decision = await service.requestAction({
    by: host,
    eventId: gate.id,
    ids: [waiting],
    action: "reject",
    undoable: true,
  });
  const open = () =>
    db.transaction((tx) => service.fillWaitlist(tx, { ...gate, join_policy: "open" }, true));
  await db.transaction((tx) => service.fillWaitlist(tx, { ...gate, capacity: 5 }));
  await expect(open()).rejects.toMatchObject({ code: "conflict" });
  await service.undo(host, gate.id, decision!.id, waiting);
  await open();
  expect((await service.membership(gate.id, waiting))?.state).toBe("active");
});
