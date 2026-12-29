import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import type { EventGate } from "@jiaoji/schema";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { eventMembers } from "../src/db";
import { createSignupService } from "../src/service";

const host = randomUUID();
const applicant = randomUUID();
const second = randomUUID();
const third = randomUUID();
let database: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;

beforeAll(async () => {
  database = await createTestDb();
  db = database.db as unknown as Db;
}, 60_000);
afterAll(async () => database?.pg.close());

function event(policy: EventGate["join_policy"]): EventGate {
  return {
    id: randomUUID(),
    title: "纸艺工坊",
    status: "published",
    invite_code: "ABCDEF",
    join_policy: policy,
    people_visibility: "members",
    registration_paused: false,
    join_deadline: null,
    ends_at: null,
    capacity: 1,
    created_at: "2027-04-11T00:00:00Z",
  };
}

function organizer() {
  const owner = {
    id: host,
    displayName: "纸艺主办",
    handle: null,
    status: "active",
    avatarUpdatedAt: null,
  };
  const cards = vi.fn(
    async (ids: string[]) => new Map(ids.includes(host) ? [[host, { ...owner }]] : []),
  );
  return { owner, cards };
}

async function workshop(policy: EventGate["join_policy"] = "open") {
  const gate = event(policy);
  const creator = organizer();
  const complete = new Set<string>();
  const registrationComplete = vi.fn(async (input: { event_id: string; user_id: string }) => ({
    complete: input.event_id === gate.id && complete.has(input.user_id),
  }));
  const eligibleUsers = vi.fn(async (_tx: unknown, event_id: string, user_ids: string[]) => {
    const answers = await Promise.all(
      user_ids.map((user_id) => registrationComplete({ event_id, user_id })),
    );
    return user_ids.filter((_, i) => answers[i]?.complete);
  });
  const lockedGate = vi.fn(async () => ({ ...gate }));
  const service = createSignupService(db, {
    rosters: { eligibleUsers },
    events: {
      gates: async () => ({ events: [{ ...gate }] }),
      lockedGate,
    },
    publications: { publishedUserIds: async () => ({ ids: [], public_ids: [] }) },
    cards: creator.cards,
  });
  await service.found(gate.id, host);
  return {
    ...creator,
    gate,
    id: gate.id,
    complete,
    registrationComplete,
    eligibleUsers,
    lockedGate,
    service,
  };
}

const missing = { code: "conflict", message: expect.stringMatching(/必填.*报名|报名.*必填/) };

it.each(["open", "approval"] as const)(
  "未完成必填报名题不能发起 %s 申请，补齐后才能继续",
  async (policy) => {
    const { service, id, registrationComplete, complete, lockedGate } = await workshop(policy);
    await expect(service.join(applicant, "ABCDEF")).rejects.toMatchObject(missing);
    expect(registrationComplete).toHaveBeenCalledWith({ event_id: id, user_id: applicant });
    expect(lockedGate).toHaveBeenCalledOnce();
    expect(await service.membership(id, applicant)).toBeNull();
    complete.add(applicant);
    const state = policy === "open" ? "active" : "pending";
    expect(await service.join(applicant, "ABCDEF")).toEqual({ state });
    expect(await service.membership(id, applicant)).toMatchObject({ state });
  },
);

it("没有核验不能普通加入仅名单活动，认领仍需本人完成报名题", async () => {
  const { service, id, registrationComplete, complete } = await workshop("roster");
  await expect(service.join(applicant, "ABCDEF")).rejects.toMatchObject({ code: "forbidden" });
  expect(registrationComplete).not.toHaveBeenCalled();
  await expect(service.admit(applicant, id, ["guest"])).rejects.toMatchObject(missing);
  expect(await service.membership(id, applicant)).toBeNull();
  complete.add(applicant);
  await service.admit(applicant, id, ["guest"]);
  expect(await service.membership(id, applicant)).toMatchObject({
    state: "active",
    duties: ["guest"],
  });
});

it("待审期间新增必填题，审批和名单直通都不能使用旧答卷", async () => {
  const { service, id, complete } = await workshop("approval");
  complete.add(applicant);
  await service.join(applicant, "ABCDEF");
  complete.clear();
  await expect(service.setMember(host, id, applicant, "approve")).rejects.toMatchObject(missing);
  await expect(service.admit(applicant, id, ["guest"])).rejects.toMatchObject(missing);
  expect(await service.membership(id, applicant)).toMatchObject({ state: "pending", duties: [] });
  complete.add(applicant);
  await service.setMember(host, id, applicant, "approve");
  expect(await service.membership(id, applicant)).toMatchObject({ state: "active" });
});

it("新题不清退已入场的人，创建者和同一成员重试都不依赖答卷服务", async () => {
  const { service, id, complete, registrationComplete } = await workshop();
  complete.add(applicant);
  await service.join(applicant, "ABCDEF");
  complete.clear();
  registrationComplete.mockClear().mockRejectedValue(new Error("模拟服务不可用"));
  expect(await service.join(host, "ABCDEF")).toEqual({ state: "active" });
  expect(await service.join(applicant, "ABCDEF")).toEqual({ state: "active" });
  await service.setMember(host, id, applicant, "approve");
  await service.admit(applicant, id, ["guest"]);
  expect(await service.membership(id, applicant)).toMatchObject({
    state: "active",
    duties: ["guest"],
  });
  expect(registrationComplete).not.toHaveBeenCalled();
});

it("主动退出后重报和移出后放回都重新核对必答题，拒绝入场不改变旧状态", async () => {
  const { service, id, complete } = await workshop();
  complete.add(applicant);
  await service.join(applicant, "ABCDEF");
  complete.clear();
  await service.leave(applicant, id);
  await expect(service.join(applicant, "ABCDEF")).rejects.toMatchObject(missing);
  expect(await service.membership(id, applicant)).toMatchObject({ state: "left" });
  complete.add(applicant);
  await service.admit(applicant, id, ["judge"]);
  complete.clear();
  await service.setMember(host, id, applicant, "remove");
  await expect(service.admit(applicant, id, [])).rejects.toMatchObject({ code: "forbidden" });
  await expect(service.setMember(host, id, applicant, "approve")).rejects.toMatchObject(missing);
  expect(await service.membership(id, applicant)).toMatchObject({ state: "removed" });
  complete.add(applicant);
  await service.setMember(host, id, applicant, "approve");
  expect(await service.membership(id, applicant)).toMatchObject({ state: "active", duties: [] });
});

it("审批改直进，缺答者保留待审，按原顺序放行答完的人且不超额", async () => {
  const { service, gate, id, complete } = await workshop("approval");
  for (const user of [applicant, second, third]) {
    complete.add(user);
    await service.join(user, "ABCDEF");
  }
  gate.join_policy = "open";
  complete.delete(applicant);
  await service.admitPending(id);
  expect(await service.membership(id, applicant)).toMatchObject({ state: "pending" });
  expect(await service.membership(id, second)).toMatchObject({ state: "active" });
  expect(await service.membership(id, third)).toMatchObject({ state: "pending" });
  complete.add(applicant);
  await service.admitPending(id);
  expect(await service.membership(id, applicant)).toMatchObject({ state: "pending" });
});

it("核验服务故障时不放行，申请仍可拒绝，无权限的人不能借审批探查答卷", async () => {
  const { service, gate, id, complete, registrationComplete } = await workshop("approval");
  complete.add(applicant);
  await service.join(applicant, "ABCDEF");
  registrationComplete.mockClear().mockRejectedValue(new Error("模拟服务不可用"));
  await expect(service.setMember(second, id, applicant, "approve")).rejects.toMatchObject({
    code: "not_found",
  });
  expect(registrationComplete).not.toHaveBeenCalled();
  const fault = { code: "unavailable", message: expect.stringContaining("重试") };
  await expect(service.setMember(host, id, applicant, "approve")).rejects.toMatchObject(fault);
  await expect(service.join(second, "ABCDEF")).rejects.toMatchObject(fault);
  await expect(service.admit(second, id, [])).rejects.toMatchObject(fault);
  gate.join_policy = "open";
  await expect(service.admitPending(id)).rejects.toMatchObject(fault);
  expect(await service.membership(id, second)).toBeNull();
  expect(await service.membership(id, applicant)).toMatchObject({ state: "pending" });
  await service.setMember(host, id, applicant, "reject");
  expect(await service.membership(id, applicant)).toMatchObject({ state: "left" });
});

it("核实主办方期间别人拿到最后一席，返回后重新查名额", async () => {
  const { service, id, complete, cards, owner } = await workshop();
  complete.add(second);
  complete.add(applicant);
  cards.mockImplementationOnce(async () => {
    await service.join(second, "ABCDEF");
    return new Map([[host, { ...owner }]]);
  });
  await expect(service.join(applicant, "ABCDEF")).rejects.toMatchObject({
    code: "conflict",
    message: "名额已满",
  });
  expect(await service.membership(id, applicant)).toBeNull();
  expect(await service.membership(id, second)).toMatchObject({ state: "active" });
});

it("审批预核期间被主办方移出，旧审批不能变成一次放回", async () => {
  const { service, id, complete, cards, owner } = await workshop("approval");
  complete.add(applicant);
  await service.join(applicant, "ABCDEF");
  cards.mockImplementationOnce(async () => {
    await service.setMember(host, id, applicant, "remove");
    return new Map([[host, { ...owner }]]);
  });
  await expect(service.setMember(host, id, applicant, "approve")).rejects.toMatchObject({
    code: "conflict",
  });
  expect(await service.membership(id, applicant)).toMatchObject({ state: "removed" });
});

it("批量预核期间撤回再申请，不能用上一次申请的核验结果入场", async () => {
  const { service, gate, id, complete, cards, owner } = await workshop("approval");
  complete.add(applicant);
  await service.join(applicant, "ABCDEF");
  gate.join_policy = "open";
  cards.mockImplementationOnce(async () => {
    await service.leave(applicant, id);
    gate.join_policy = "approval";
    await service.join(applicant, "ABCDEF");
    gate.join_policy = "open";
    return new Map([[host, { ...owner }]]);
  });
  await service.admitPending(id);
  expect(await service.membership(id, applicant)).toMatchObject({ state: "pending" });
});

it("批量核验出错不能只放行已查完的一部分", async () => {
  const { service, gate, id, complete, registrationComplete } = await workshop("approval");
  gate.capacity = null;
  for (const user of [applicant, second]) {
    complete.add(user);
    await service.join(user, "ABCDEF");
  }
  gate.join_policy = "open";
  registrationComplete
    .mockResolvedValueOnce({ complete: true })
    .mockRejectedValueOnce(new Error("模拟超时"));
  await expect(service.admitPending(id)).rejects.toMatchObject({ code: "unavailable" });
  expect(await service.membership(id, applicant)).toMatchObject({ state: "pending" });
  expect(await service.membership(id, second)).toMatchObject({ state: "pending" });
});

it("批量核验时活动已切回审批，不能按过期的直进规则放人", async () => {
  const { service, gate, id, complete, cards, owner } = await workshop("approval");
  complete.add(applicant);
  await service.join(applicant, "ABCDEF");
  gate.join_policy = "open";
  cards.mockImplementationOnce(async () => {
    gate.join_policy = "approval";
    return new Map([[host, { ...owner }]]);
  });
  await service.admitPending(id);
  expect(await service.membership(id, applicant)).toMatchObject({ state: "pending" });
});

it("答题未通过后立即能重报，不占用或释放别人的名额", async () => {
  const { service, id, eligibleUsers } = await workshop();
  eligibleUsers.mockResolvedValueOnce([]).mockResolvedValueOnce([applicant]);
  await expect(service.join(applicant, "ABCDEF")).rejects.toMatchObject(missing);
  expect(await service.membership(id, applicant)).toBeNull();
  await service.join(applicant, "ABCDEF");
  expect(eligibleUsers).toHaveBeenCalledTimes(2);
  expect(await service.membership(id, applicant)).toMatchObject({ state: "active" });
});

it.each(["admit", "join"])("%s 入场核验事务中断，前面的操作一起回滚", async (mode) => {
  const { service, id, eligibleUsers } = await workshop();
  eligibleUsers.mockImplementationOnce(async (tx) => {
    const current = tx as Parameters<Parameters<Db["transaction"]>[0]>[0];
    await current.insert(eventMembers).values({ eventId: id, userId: second, state: "pending" });
    throw new Error("模拟数据库连接中断");
  });
  const result =
    mode === "admit" ? service.admit(applicant, id, []) : service.join(applicant, "ABCDEF");
  await expect(result).rejects.toMatchObject({ code: "unavailable" });
  expect(await service.membership(id, applicant)).toBeNull();
  expect(await service.membership(id, second)).toBeNull();
});

it("核验返回别人的编号时整批停止，重试不重复报名", async () => {
  const { service, id, eligibleUsers, complete } = await workshop();
  eligibleUsers.mockResolvedValueOnce([second]);
  await expect(service.join(applicant, "ABCDEF")).rejects.toMatchObject({ code: "unavailable" });
  expect(await service.membership(id, applicant)).toBeNull();
  complete.add(applicant);
  await service.join(applicant, "ABCDEF");
  await service.join(applicant, "ABCDEF");
  expect(eligibleUsers).toHaveBeenCalledTimes(2);
});

it("300 人审批改直进只核验一批，缺答案的人原位等候", async () => {
  const { service, complete, id, gate, eligibleUsers } = await workshop("approval");
  const applicants = Array.from({ length: 300 }, () => randomUUID());
  const values = applicants.map((userId, i) => {
    if (i % 5) complete.add(userId);
    return {
      eventId: id,
      userId,
      state: "pending",
      createdAt: new Date(Date.UTC(2027, 0, 1, 0, 0, i)),
    };
  });
  await db.insert(eventMembers).values(values);
  gate.join_policy = "open";
  gate.capacity = 300;
  await service.admitPending(id);
  expect(eligibleUsers).toHaveBeenCalledTimes(1);
  expect(eligibleUsers).toHaveBeenCalledWith(expect.anything(), id, applicants);
  expect(await service.counts([id])).toEqual([{ event_id: id, active: 240, pending: 60 }]);
  expect(await service.membership(id, applicants[0]!)).toMatchObject({ state: "pending" });
  expect(await service.membership(id, applicants[299]!)).toMatchObject({ state: "active" });
}, 30_000);

it("创建者预核时已注销，即使注销消息尚未送达也不能再放行", async () => {
  const { service, gate, id, complete, owner, eligibleUsers } = await workshop("approval");
  complete.add(applicant);
  await service.join(applicant, "ABCDEF");
  owner.status = "deleting";
  const stopped = { code: "conflict", message: expect.stringContaining("停止") };
  await expect(service.setMember(host, id, applicant, "approve")).rejects.toMatchObject(stopped);
  expect(eligibleUsers).toHaveBeenCalledTimes(2);
  await expect(service.admit(applicant, id, ["guest"])).rejects.toMatchObject(stopped);
  complete.add(second);
  await expect(service.join(second, "ABCDEF")).rejects.toMatchObject(stopped);
  gate.join_policy = "open";
  await expect(service.admitPending(id)).rejects.toMatchObject(stopped);
  expect(await service.membership(id, applicant)).toMatchObject({ state: "pending", duties: [] });
  expect(await service.membership(id, second)).toBeNull();
});

it("预核拿到有效快照，等锁期间注销消息先落库也不能入场", async () => {
  const { service, id, gate, complete, owner, cards, eligibleUsers } = await workshop();
  complete.add(applicant);
  const snapshot = { ...owner };
  cards.mockImplementationOnce(async () => {
    owner.status = "deleting";
    gate.admissions_closed = true;
    return new Map([[host, snapshot]]);
  });
  await expect(service.join(applicant, "ABCDEF")).rejects.toMatchObject({
    code: "conflict",
    message: expect.stringContaining("停止"),
  });
  expect(snapshot.status).toBe("active");
  expect(eligibleUsers).not.toHaveBeenCalled();
  expect(await service.membership(id, applicant)).toBeNull();
});

it("创建者状态暂不可用不占位，恢复后重试，已有成员不依赖再次查账号", async () => {
  const { service, id, complete, cards } = await workshop();
  complete.add(applicant);
  const fault = { code: "unavailable", message: expect.stringContaining("重试") };
  cards.mockResolvedValueOnce(new Map()).mockRejectedValueOnce(new Error("模拟故障"));
  await expect(service.join(applicant, "ABCDEF")).rejects.toMatchObject(fault);
  await expect(service.admit(applicant, id, [])).rejects.toMatchObject(fault);
  expect(await service.membership(id, applicant)).toBeNull();
  expect(await service.join(applicant, "ABCDEF")).toEqual({ state: "active" });
  cards.mockClear().mockRejectedValue(new Error("模拟故障"));
  expect(await service.join(applicant, "ABCDEF")).toEqual({ state: "active" });
  expect(cards).not.toHaveBeenCalled();
});
