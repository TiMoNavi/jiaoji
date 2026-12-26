import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { AppError } from "@jiaoji/server";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import {
  claimEmail,
  claimStudent,
  enrollmentFixture,
  host,
  visitor,
  upload,
  now,
} from "./fixtures/enrollment";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60000);
afterAll(async () => memory?.pg.close());

const prefill = { name: "虚构松枝", role: "", interests: [], skills: [], material: "" };
type Fixture = ReturnType<typeof enrollmentFixture>;

function barrier() {
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { release, wait };
}

function holdAdmission(
  { admit, states }: Fixture,
  outcome: "denied" | "ok" | "already-in" = "denied",
) {
  const started = barrier(),
    finish = barrier();
  admit.mockImplementationOnce(async () => {
    if (outcome === "already-in") states.set(visitor, "active");
    started.release();
    await finish.wait;
    if (outcome === "denied") throw new AppError("forbidden", "未能入场");
    if (outcome === "ok") states.set(visitor, "active");
    return {};
  });
  return { started: started.wait, finish: finish.release };
}

async function expectBusy({ peer, event, saveOnboarding }: Fixture) {
  const results = await Promise.allSettled([
    peer.mine(visitor, event.id),
    peer.confirm(visitor, event.id, prefill),
    peer.claim(visitor, claimEmail),
  ]);
  for (const result of results)
    expect(result).toMatchObject({
      status: "rejected",
      reason: { code: "conflict", message: expect.stringContaining("稍后") },
    });
  expect(saveOnboarding).not.toHaveBeenCalled();
}

it("实例甲正在入场，乙不能读写预填或重试绕过。甲失败后不留归属，乙可重新核验", async () => {
  const fixture = enrollmentFixture(db);
  const { event, service, peer, admit, overview, importRows } = fixture;
  await importRows();
  const gate = holdAdmission(fixture);
  const result = expect(service.claim(visitor, claimEmail)).rejects.toMatchObject({
    code: "forbidden",
  });
  await gate.started;
  try {
    await expectBusy(fixture);
    expect((await overview()).claimed).toBe(0);
    expect(admit).toHaveBeenCalledTimes(1);
  } finally {
    gate.finish();
    await result;
  }
  expect(await peer.mine(visitor, event.id)).toEqual({ state: null, prefill: null });
  expect((await peer.claim(visitor, claimEmail)).admitted).toBe(true);
});

it("实例甲成功后才向乙开放预填，重复核验不会重发职责", async () => {
  const fixture = enrollmentFixture(db);
  const { event, service, peer, admit, importRows, saveOnboarding } = fixture;
  await importRows();
  const gate = holdAdmission(fixture, "ok");
  const first = service.claim(visitor, claimEmail);
  await gate.started;
  try {
    await expectBusy(fixture);
  } finally {
    gate.finish();
    await first;
  }
  expect(await peer.mine(visitor, event.id)).toMatchObject({
    state: "claimed",
    prefill: { name: "虚构林" },
  });
  await peer.confirm(visitor, event.id, prefill);
  expect(saveOnboarding).toHaveBeenCalledOnce();
  expect((await peer.claim(visitor, claimEmail)).admitted).toBe(true);
  expect(admit).toHaveBeenCalledTimes(1);
});

it("已认领的人重新入场也需等报名完成，其它实例不重新发职责", async () => {
  const fixture = enrollmentFixture(db);
  const { service, states, importRows, admit } = fixture;
  await importRows();
  await service.claim(visitor, claimEmail);
  states.set(visitor, "left");
  const gate = holdAdmission(fixture, "ok");
  const rejoin = service.claim(visitor, claimEmail);
  await gate.started;
  try {
    await expectBusy(fixture);
  } finally {
    gate.finish();
    await rejoin;
  }
  expect(admit).toHaveBeenCalledTimes(2);
  expect(admit.mock.calls[1]![0].duties).toEqual([]);
});

it("人工审批正在入场时，其它实例不能重复批准、驳回或领取资料", async () => {
  const fixture = enrollmentFixture(db, "approval");
  const { event, service, peer, importRows, overview } = fixture;
  await importRows(upload(["student", "email"]));
  await service.claim(visitor, claimStudent);
  const row = (await overview()).entries[0]!;
  const gate = holdAdmission(fixture);
  const approval = expect(
    service.approve(host, event.id, row.applications[0]!.id),
  ).rejects.toMatchObject({
    code: "forbidden",
  });
  await gate.started;
  try {
    await expectBusy(fixture);
    await expect(
      peer.import(host, event.id, upload(["student"], true, "虚构新,new@example.invalid,S001,")),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(peer.approve(host, event.id, row.applications[0]!.id)).rejects.toMatchObject({
      code: "conflict",
    });
    await expect(peer.reject(host, event.id, row.applications[0]!.id)).rejects.toMatchObject({
      code: "conflict",
    });
  } finally {
    gate.finish();
    await approval;
  }
  expect(await peer.mine(visitor, event.id)).toEqual({ state: "awaiting", prefill: null });
});

it("过期后乙可重新核验。甲迟到的失败只释放自己的标记", async () => {
  const fixture = enrollmentFixture(db);
  const { service, peer, importRows, advance, event } = fixture;
  await importRows();
  const old = holdAdmission(fixture),
    fresh = holdAdmission(fixture, "ok");
  const first = expect(service.claim(visitor, claimEmail)).rejects.toMatchObject({
    code: "forbidden",
  });
  await old.started;
  advance(65000);
  const retry = peer.claim(visitor, claimEmail);
  await fresh.started;
  old.finish();
  await first;
  try {
    await expect(service.mine(visitor, event.id)).rejects.toMatchObject({ code: "conflict" });
  } finally {
    fresh.finish();
    await retry;
  }
  expect((await service.mine(visitor, event.id)).state).toBe("claimed");
});

it("原请求已入场但未确认时，过期恢复只补归属，旧响应不能再确认或重发职责", async () => {
  const fixture = enrollmentFixture(db);
  const { service, peer, admit, importRows, advance } = fixture;
  await importRows();
  const old = holdAdmission(fixture, "already-in");
  const first = service.claim(visitor, claimEmail);
  await old.started;
  advance(65000);
  try {
    expect((await peer.claim(visitor, claimEmail)).admitted).toBe(true);
    expect(admit).toHaveBeenCalledTimes(1);
  } finally {
    old.finish();
  }
  await expect(first).rejects.toMatchObject({ code: "conflict" });
});

it.each([true, false])("被移出后重复认领、读取和修改预填全部拒绝，直通为 %s", async (admits) => {
  const { service, peer, event, states, importRows, saveOnboarding } = enrollmentFixture(db);
  await importRows(upload(["email"], admits));
  await service.claim(visitor, claimEmail);
  states.set(visitor, "removed");
  await expect(peer.claim(visitor, claimEmail)).rejects.toMatchObject({ code: "forbidden" });
  await expect(peer.mine(visitor, event.id)).rejects.toMatchObject({ code: "forbidden" });
  await expect(peer.confirm(visitor, event.id, prefill)).rejects.toMatchObject({
    code: "forbidden",
  });
  expect(saveOnboarding).not.toHaveBeenCalled();
});

it("报名应答后实际已被移出，不能提交本次归属", async () => {
  const { service, states, importRows, admit, overview } = enrollmentFixture(db);
  await importRows();
  admit.mockImplementationOnce(async () => {
    states.set(visitor, "removed");
    return {};
  });
  await expect(service.claim(visitor, claimEmail)).rejects.toMatchObject({ code: "forbidden" });
  expect((await overview()).claimed).toBe(0);
});

it("精确到结束瞬间，不再接收入场，已允许清理名单", async () => {
  const { event, service, importRows, enrollment } = enrollmentFixture(db, "roster");
  await importRows();
  event.ends_at = now;
  await expect(service.claim(visitor, claimEmail)).rejects.toMatchObject({ code: "gone" });
  await service.destroy(host, event.id);
  expect((await enrollment()).configured).toBe(false);
});

it("同一实例混合大小写 UUID 仍排队，失败后不会先读到归属", async () => {
  const fixture = enrollmentFixture(db);
  const { event, service, importRows } = fixture;
  await importRows();
  const gate = holdAdmission(fixture);
  const pending = expect(service.claim(visitor, claimEmail)).rejects.toMatchObject({
    code: "forbidden",
  });
  await gate.started;
  const read = service.mine(visitor.toUpperCase(), event.id.toUpperCase());
  gate.finish();
  await pending;
  expect(await read).toEqual({ state: null, prefill: null });
});

it("临时标记释放失败可重试，连续失败要提示稍后核验", async () => {
  const { service, importRows, admit } = enrollmentFixture(db);
  await importRows();
  const transactions = vi.spyOn(db, "transaction");
  const failed = new Error("虚构存储故障");
  admit.mockImplementationOnce(async () => {
    transactions.mockRejectedValueOnce(failed).mockRejectedValueOnce(failed);
    throw new AppError("forbidden", "未能入场");
  });
  try {
    await expect(service.claim(visitor, claimEmail)).rejects.toMatchObject({
      code: "unavailable",
      message: expect.stringContaining("稍后"),
    });
  } finally {
    transactions.mockRestore();
  }
});

it("报名已经成功但响应丢失，查到已在场后原子确认，重试不重复授权", async () => {
  const { service, peer, admit, states, importRows, event } = enrollmentFixture(db);
  await importRows();
  admit.mockImplementationOnce(async () => {
    states.set(visitor, "active");
    throw new Error("虚构超时");
  });
  expect(await service.claim(visitor, claimEmail)).toMatchObject({
    state: "claimed",
    admitted: true,
  });
  expect((await peer.mine(visitor, event.id)).prefill?.name).toBe("虚构林");
  expect((await peer.claim(visitor, claimEmail)).admitted).toBe(true);
  expect(admit).toHaveBeenCalledTimes(1);
});

it("入场后状态查询暂不可用，保留原尝试，过期后仅确认归属", async () => {
  const { service, peer, admit, states, signups, importRows, event, advance } =
    enrollmentFixture(db);
  await importRows();
  const membership = vi.spyOn(signups, "membership");
  admit.mockImplementationOnce(async () => {
    states.set(visitor, "active");
    membership.mockRejectedValue(new Error("虚构查询中断"));
    return {};
  });
  try {
    await expect(service.claim(visitor, claimEmail)).rejects.toMatchObject({
      code: "unavailable",
      message: expect.stringContaining("稍后"),
    });
  } finally {
    membership.mockRestore();
  }
  await expect(peer.mine(visitor, event.id)).rejects.toMatchObject({ code: "conflict" });
  advance(65000);
  expect((await peer.claim(visitor, claimEmail)).admitted).toBe(true);
  expect(admit).toHaveBeenCalledTimes(1);
});

it("确认过程禁止并发替换名单或移走正在核验的行", async () => {
  const fixture = enrollmentFixture(db);
  const { service, peer, event, importRows } = fixture;
  await importRows();
  const gate = holdAdmission(fixture);
  const claim = expect(service.claim(visitor, claimEmail)).rejects.toMatchObject({
    code: "forbidden",
  });
  await gate.started;
  try {
    await expect(peer.destroy(host, event.id)).rejects.toMatchObject({ code: "conflict" });
    await expect(peer.import(host, event.id, upload())).rejects.toMatchObject({ code: "conflict" });
  } finally {
    gate.finish();
    await claim;
  }
});

it("入场请求超时，稍后才查到已生效，原标记仍能防止重复授予", async () => {
  const { service, peer, importRows, states, admit, advance } = enrollmentFixture(db);
  await importRows();
  admit.mockRejectedValueOnce(new Error("模拟应答超时"));
  await expect(service.claim(visitor, claimEmail)).rejects.toMatchObject({ code: "unavailable" });
  states.set(visitor, "active");
  await expect(peer.claim(visitor, claimEmail)).rejects.toMatchObject({ code: "conflict" });
  advance(60_000);
  expect((await peer.claim(visitor, claimEmail)).admitted).toBe(true);
  expect(admit).toHaveBeenCalledTimes(1);
});

it("第一次释放遇到存储瞬断，重试成功后保留原始拒绝原因", async () => {
  const { service, peer, importRows, admit } = enrollmentFixture(db);
  await importRows();
  const transactions = vi.spyOn(db, "transaction");
  admit.mockImplementationOnce(async () => {
    transactions.mockRejectedValueOnce(new Error("写入暂时不可用"));
    throw new AppError("forbidden", "本次申请已被拒绝");
  });
  try {
    await expect(service.claim(visitor, claimEmail)).rejects.toMatchObject({ code: "forbidden" });
  } finally {
    transactions.mockRestore();
  }
  expect((await peer.claim(visitor, claimEmail)).admitted).toBe(true);
});
