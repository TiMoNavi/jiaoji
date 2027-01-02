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
  const cards = vi.fn(async (ids: string[]) => new Map(ids.includes(host) ? [[host, owner]] : []));
  return { owner, cards };
}

async function workshop(policy: EventGate["join_policy"] = "open") {
  const gate = event(policy);
  const creator = organizer();
  const complete = new Set<string>();
  const registrationComplete = vi.fn(async (input: { event_id: string; user_id: string }) => ({
    complete: input.event_id === gate.id && complete.has(input.user_id),
  }));
  const beginRegistration = vi.fn(
    async ({ event_id, user_ids }: { event_id: string; user_ids: string[] }) => {
      const answers = await Promise.all(
        user_ids.map((user_id) => registrationComplete({ event_id, user_id })),
      );
      return { token: randomUUID(), eligible: user_ids.filter((_, i) => answers[i]?.complete) };
    },
  );
  const finishRegistration = vi.fn(async (_input: { token: string }) => ({}));
  const finishJoin = vi.fn(async () => ({}));
  const service = createSignupService(db, {
    rosters: { beginRegistration, finishRegistration },
    events: {
      gates: async () => ({ events: [{ ...gate }] }),
      beginJoin: async () => ({ event: { ...gate }, token: randomUUID() }),
      finishJoin,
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
    beginRegistration,
    finishRegistration,
    finishJoin,
    service,
  };
}

const missing = { code: "conflict", message: expect.stringMatching(/必填.*报名|报名.*必填/) };

it.each(["open", "approval"] as const)(
  "未完成必填报名题不能发起 %s 申请，补齐后才能继续",
  async (policy) => {
    const { service, id, registrationComplete, complete, finishJoin } = await workshop(policy);
    await expect(service.join(applicant, "ABCDEF")).rejects.toMatchObject(missing);
    expect(registrationComplete).toHaveBeenCalledWith({ event_id: id, user_id: applicant });
    expect(finishJoin).toHaveBeenCalledOnce();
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

it("答卷核验期间别人拿到最后一席，返回后重新查名额", async () => {
  const { service, id, complete, registrationComplete } = await workshop();
  complete.add(second);
  registrationComplete.mockImplementationOnce(async () => {
    await service.join(second, "ABCDEF");
    return { complete: true };
  });
  await expect(service.join(applicant, "ABCDEF")).rejects.toMatchObject({
    code: "conflict",
    message: "名额已满",
  });
  expect(await service.membership(id, applicant)).toBeNull();
  expect(await service.membership(id, second)).toMatchObject({ state: "active" });
});

it("审批核验期间被主办方移出，旧审批不能变成一次放回", async () => {
  const { service, id, complete, registrationComplete } = await workshop("approval");
  complete.add(applicant);
  await service.join(applicant, "ABCDEF");
  registrationComplete.mockImplementationOnce(async () => {
    await service.setMember(host, id, applicant, "remove");
    return { complete: true };
  });
  await expect(service.setMember(host, id, applicant, "approve")).rejects.toMatchObject({
    code: "conflict",
  });
  expect(await service.membership(id, applicant)).toMatchObject({ state: "removed" });
});

it("批量核验期间撤回再申请，不能用上一次申请的核验结果入场", async () => {
  const { service, gate, id, complete, registrationComplete } = await workshop("approval");
  complete.add(applicant);
  await service.join(applicant, "ABCDEF");
  gate.join_policy = "open";
  registrationComplete.mockImplementationOnce(async () => {
    await service.leave(applicant, id);
    gate.join_policy = "approval";
    await service.join(applicant, "ABCDEF");
    gate.join_policy = "open";
    return { complete: true };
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
  const { service, gate, id, complete, registrationComplete } = await workshop("approval");
  complete.add(applicant);
  await service.join(applicant, "ABCDEF");
  gate.join_policy = "open";
  registrationComplete.mockImplementationOnce(async () => {
    gate.join_policy = "approval";
    return { complete: true };
  });
  await service.admitPending(id);
  expect(await service.membership(id, applicant)).toMatchObject({ state: "pending" });
});

it("写入完成后释放本次题版，失败也释放，其他预约不受影响", async () => {
  const { service, beginRegistration, finishRegistration } = await workshop();
  const token = randomUUID(),
    other = randomUUID();
  beginRegistration
    .mockResolvedValueOnce({ token, eligible: [] })
    .mockResolvedValueOnce({ token: other, eligible: [applicant] });
  await expect(service.join(applicant, "ABCDEF")).rejects.toMatchObject(missing);
  expect(finishRegistration).toHaveBeenCalledWith({ token });
  await service.join(applicant, "ABCDEF");
  expect(finishRegistration).toHaveBeenCalledWith({ token: other });
  expect(finishRegistration).toHaveBeenCalledTimes(2);
});

it.each(["admit", "join"])("%s 入场恰好到 30 秒时释放预约，不占座", async (mode) => {
  const { service, beginRegistration, finishRegistration, finishJoin, id } = await workshop();
  // 这两个时刻相减会得到 29999.999999999996，实际正好到了截止时刻。
  const start = 9_000.000009;
  const timer = vi.spyOn(performance, "now").mockReturnValue(start);
  try {
    if (mode === "admit") {
      const token = randomUUID();
      beginRegistration.mockImplementationOnce(async () => {
        timer.mockReturnValue(start + 30_000);
        return { token, eligible: [applicant] };
      });
      await expect(service.admit(applicant, id, [])).rejects.toMatchObject({ code: "conflict" });
      expect(finishRegistration).toHaveBeenCalledWith({ token });
    } else {
      timer.mockReturnValueOnce(start).mockReturnValue(start + 30_000);
      await expect(service.join(applicant, "ABCDEF")).rejects.toMatchObject({
        message: "本次报名超时，请刷新后重试",
      });
      expect(finishJoin).toHaveBeenCalledOnce();
    }
    expect(await service.membership(id, applicant)).toBeNull();
  } finally {
    timer.mockRestore();
  }
});

it("核验返回别人的编号时整批停止，重试结束标记不重复报名", async () => {
  const { service, id, beginRegistration, finishRegistration } = await workshop();
  const token = randomUUID();
  beginRegistration.mockResolvedValueOnce({ token, eligible: [second] });
  finishRegistration.mockRejectedValueOnce(new Error("模拟网络中断"));
  await expect(service.join(applicant, "ABCDEF")).rejects.toMatchObject({ code: "unavailable" });
  expect(await service.membership(id, applicant)).toBeNull();
  expect(finishRegistration).toHaveBeenCalledTimes(2);
});

it("300 人审批改直进只核验一批，缺答案的人原位等候", async () => {
  const { service, complete, id, gate, beginRegistration, finishRegistration } =
    await workshop("approval");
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
  expect(beginRegistration).toHaveBeenCalledTimes(1);
  expect(beginRegistration).toHaveBeenCalledWith({ event_id: id, user_ids: applicants });
  expect(finishRegistration).toHaveBeenCalledTimes(1);
  expect(await service.counts([id])).toEqual([{ event_id: id, active: 240, pending: 60 }]);
  expect(await service.membership(id, applicants[0]!)).toMatchObject({ state: "pending" });
  expect(await service.membership(id, applicants[299]!)).toMatchObject({ state: "active" });
}, 30_000);

it("创建者注销消息尚未送达，核对答卷途中注销也不能再放行", async () => {
  const { service, gate, id, complete, owner, registrationComplete, finishRegistration } =
    await workshop("approval");
  complete.add(applicant);
  await service.join(applicant, "ABCDEF");
  registrationComplete.mockImplementationOnce(async () => {
    owner.status = "deleting";
    return { complete: true };
  });
  const stopped = { code: "conflict", message: expect.stringContaining("停止") };
  await expect(service.setMember(host, id, applicant, "approve")).rejects.toMatchObject(stopped);
  expect(finishRegistration).toHaveBeenCalledTimes(2);
  await expect(service.admit(applicant, id, ["guest"])).rejects.toMatchObject(stopped);
  complete.add(second);
  await expect(service.join(second, "ABCDEF")).rejects.toMatchObject(stopped);
  gate.join_policy = "open";
  await expect(service.admitPending(id)).rejects.toMatchObject(stopped);
  expect(await service.membership(id, applicant)).toMatchObject({ state: "pending", duties: [] });
  expect(await service.membership(id, second)).toBeNull();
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
