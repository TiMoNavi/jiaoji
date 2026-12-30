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

async function setup() {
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
    events: { gates: async () => ({ events: [gate] }), lockedGate: vi.fn() },
    rosters: { eligibleUsers: vi.fn() },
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
