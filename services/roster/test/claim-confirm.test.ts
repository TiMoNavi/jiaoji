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
  second,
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

// PGlite 在同一连接排队，跨连接的场次锁另有 PostgreSQL 并发检查。
async function blocked<T>(work: Promise<T>, release: () => void) {
  let done = false;
  const result = work.finally(() => {
    done = true;
  });
  try {
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(done).toBe(false);
  } finally {
    release();
  }
  return result;
}

it("实例甲核验失败时乙的读写不先拿到预填，回滚后仍可重试", async () => {
  const fixture = enrollmentFixture(db);
  const { event, service, peer, admit, overview, importRows, saveOnboarding } = fixture;
  await importRows();
  const gate = holdAdmission(fixture);
  const result = expect(service.claim(visitor, claimEmail)).rejects.toMatchObject({
    code: "forbidden",
  });
  await gate.started;
  const checks = Promise.allSettled([
    peer.mine(visitor, event.id),
    peer.confirm(visitor, event.id, prefill),
  ]);
  const [read, write] = await blocked(checks, gate.finish);
  await result;
  expect(read).toMatchObject({ status: "fulfilled", value: { state: null, prefill: null } });
  expect(write).toMatchObject({ status: "rejected", reason: { code: "not_found" } });
  expect(saveOnboarding).not.toHaveBeenCalled();
  expect((await overview()).claimed).toBe(0);
  expect(admit).toHaveBeenCalledTimes(1);
  expect((await peer.claim(visitor, claimEmail)).admitted).toBe(true);
});

it("实例甲提交后才向乙开放预填，重复核验不重发职责", async () => {
  const fixture = enrollmentFixture(db);
  const { event, service, peer, admit, importRows, saveOnboarding } = fixture;
  await importRows();
  const gate = holdAdmission(fixture, "ok");
  const first = service.claim(visitor, claimEmail);
  await gate.started;
  const read = await blocked(peer.mine(visitor, event.id), gate.finish);
  await first;
  expect(read).toMatchObject({ state: "claimed", prefill: { name: "虚构林" } });
  await peer.confirm(visitor, event.id, prefill);
  expect(saveOnboarding).toHaveBeenCalledOnce();
  expect((await peer.claim(visitor, claimEmail)).admitted).toBe(true);
  expect(admit).toHaveBeenCalledTimes(1);
});

it("已认领者重新入场也要等提交，其他实例不重新发职责", async () => {
  const fixture = enrollmentFixture(db);
  const { service, peer, states, importRows, admit } = fixture;
  await importRows();
  await service.claim(visitor, claimEmail);
  states.set(visitor, "left");
  const gate = holdAdmission(fixture, "ok");
  const rejoin = service.claim(visitor, claimEmail);
  await gate.started;
  const retry = await blocked(peer.claim(visitor, claimEmail), gate.finish);
  expect(retry.admitted).toBe(true);
  await rejoin;
  expect(admit).toHaveBeenCalledTimes(2);
  expect(admit.mock.calls[1]![0].duties).toEqual([]);
});

it("人工审批入场期间，其他实例不能重复批准、驳回或领取别人的资料", async () => {
  const fixture = enrollmentFixture(db, "approval");
  const { event, service, peer, importRows, overview, admit } = fixture;
  await importRows(upload(["student", "email"]));
  await service.claim(visitor, claimStudent);
  const id = (await overview()).entries[0]!.applications[0]!.id;
  const gate = holdAdmission(fixture, "ok");
  const approval = service.approve(host, event.id, id);
  await gate.started;
  const pending = Promise.allSettled([
    peer.approve(host, event.id, id),
    peer.reject(host, event.id, id),
  ]);
  const results = await blocked(pending, gate.finish);
  await approval;
  for (const result of results)
    expect(result).toMatchObject({ status: "rejected", reason: { code: "conflict" } });
  expect(admit).toHaveBeenCalledOnce();
  expect((await peer.mine(visitor, event.id)).state).toBe("claimed");
});

it("超过旧保护时限时乙仍需等待甲回滚，然后可以立即重试", async () => {
  const fixture = enrollmentFixture(db);
  const { service, peer, importRows, advance, event } = fixture;
  await importRows();
  const old = holdAdmission(fixture);
  const first = expect(service.claim(visitor, claimEmail)).rejects.toMatchObject({
    code: "forbidden",
  });
  await old.started;
  advance(65_000);
  const retry = await blocked(peer.claim(visitor, claimEmail), old.finish);
  await first;
  expect(retry.admitted).toBe(true);
  expect((await service.mine(visitor, event.id)).state).toBe("claimed");
});

it("原请求写入成员尚未提交时不重发职责，旧时限后也只有一份归属", async () => {
  const fixture = enrollmentFixture(db);
  const { service, peer, admit, importRows, advance } = fixture;
  await importRows();
  const old = holdAdmission(fixture, "already-in");
  const first = service.claim(visitor, claimEmail);
  await old.started;
  advance(65_000);
  const second = await blocked(peer.claim(visitor, claimEmail), old.finish);
  expect((await first).admitted).toBe(true);
  expect(second.admitted).toBe(true);
  expect(admit).toHaveBeenCalledOnce();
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

it("入场被拒保留拒绝原因，只用一个事务，不需清理或重试", async () => {
  const { service, importRows, admit } = enrollmentFixture(db);
  await importRows();
  const transactions = vi.spyOn(db, "transaction");
  admit.mockRejectedValueOnce(new AppError("forbidden", "未能入场"));
  try {
    await expect(service.claim(visitor, claimEmail)).rejects.toMatchObject({
      code: "forbidden",
      message: "未能入场",
    });
    expect(transactions).toHaveBeenCalledOnce();
  } finally {
    transactions.mockRestore();
  }
});

it("报名已经提交但原响应丢失，重试不重复授权", async () => {
  const { service, peer, admit, importRows, event } = enrollmentFixture(db);
  await importRows();
  const claim = async () => {
    await service.claim(visitor, claimEmail);
    throw new Error("模拟发送响应失败");
  };
  await expect(claim()).rejects.toThrow("模拟发送响应失败");
  expect((await peer.mine(visitor, event.id)).prefill?.name).toBe("虚构林");
  expect((await peer.claim(visitor, claimEmail)).admitted).toBe(true);
  expect(admit).toHaveBeenCalledOnce();
});

it("核对实际状态失败时回滚归属，恢复后立即可重试", async () => {
  const { service, peer, admit, signups, importRows, event } = enrollmentFixture(db);
  await importRows();
  const membership = vi.spyOn(signups, "membership");
  admit.mockImplementationOnce(async () => {
    membership.mockRejectedValueOnce(new AppError("unavailable", "稍后重试"));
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
  expect(await peer.mine(visitor, event.id)).toEqual({ state: null, prefill: null });
  expect((await peer.claim(visitor, claimEmail)).admitted).toBe(true);
  expect(admit).toHaveBeenCalledTimes(2);
});

it.each(["destroy", "import"])(
  "确认过程串行处理名单的 %s，失败前不会替换或移走正在核验的行",
  async (action) => {
    const fixture = enrollmentFixture(db);
    const { service, peer, event, importRows, overview } = fixture;
    await importRows();
    const gate = holdAdmission(fixture);
    const claim = expect(service.claim(visitor, claimEmail)).rejects.toMatchObject({
      code: "forbidden",
    });
    await gate.started;
    const work =
      action === "destroy" ? peer.destroy(host, event.id) : peer.import(host, event.id, upload());
    await blocked(Promise.resolve<unknown>(work), gate.finish);
    await claim;
    expect((await overview()).claimed).toBe(0);
  },
);

it("事务内成员写入失败，恢复后只授予一次职责", async () => {
  const { service, peer, importRows, admit, overview } = enrollmentFixture(db);
  await importRows();
  admit.mockRejectedValueOnce(new AppError("unavailable", "模拟写入中断"));
  await expect(service.claim(visitor, claimEmail)).rejects.toMatchObject({ code: "unavailable" });
  expect((await overview()).claimed).toBe(0);
  expect((await peer.claim(visitor, claimEmail)).admitted).toBe(true);
  expect((await service.claim(visitor, claimEmail)).admitted).toBe(true);
  expect(admit).toHaveBeenCalledTimes(2);
});

it("首个事务未提交时，另一人不能从相同凭证拿到已认领的行", async () => {
  const fixture = enrollmentFixture(db);
  const { service, peer, event, importRows, admit } = fixture;
  await importRows();
  const gate = holdAdmission(fixture, "ok");
  const first = service.claim(visitor, claimEmail);
  await gate.started;
  const retry = await blocked(peer.claim(second, claimEmail), gate.finish);
  await first;
  expect(retry).toMatchObject({ state: "not_found", admitted: false, prefill: null });
  expect(await peer.mine(second, event.id)).toEqual({ state: null, prefill: null });
  expect(admit).toHaveBeenCalledOnce();
});
