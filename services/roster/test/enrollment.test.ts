import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { AppError } from "@jiaoji/server";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import {
  claimEmail,
  claimStudent,
  enrollmentFixture,
  host,
  past,
  second,
  upload,
  visitor,
} from "./fixtures/enrollment";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;

beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60000);

afterAll(async () => memory?.pg.close());

it("草稿能配名单，未配置或空表不能算就绪，管理者以外的人不能改", async () => {
  const { event, enrollment, service, configure, importRows, overview } = enrollmentFixture(db);
  event.status = "draft";
  expect(await enrollment()).toEqual({ configured: false, admits: true, ready: false });
  await expect(configure(false)).rejects.toMatchObject({ code: "conflict" });
  await importRows(upload(["email"], false, "没有有效联系方式,,,"));
  expect(await enrollment()).toEqual({ configured: true, admits: false, ready: false });
  await importRows();
  expect(await enrollment()).toEqual({ configured: true, admits: false, ready: true });
  await expect(service.configure(visitor, event.id, { admits: true })).rejects.toMatchObject({
    code: "not_found",
  });
  expect(await overview()).toMatchObject({ admits: false, total: 1 });
  await configure(true);
  expect(await overview()).toMatchObject({ admits: true });
});

it.each([
  ["link", "link"],
  ["student_code", "code"],
] as const)("%s 须有可用凭据，单有名单不能发布", async (method, kind) => {
  const { event, service, enrollment, importRows } = enrollmentFixture(db, "roster");
  event.status = "draft";
  await importRows(upload([method]));
  expect(await enrollment()).toEqual({ configured: true, admits: true, ready: false });
  await service.credentials(host, event.id, kind);
  expect(await enrollment()).toEqual({ configured: true, admits: true, ready: true });
});

it("仅名单和只填资料互斥，不能强行覆盖原值，已发布后不能删掉最后的有效核验方式", async () => {
  const { event, service, configure, importRows, overview, enrollment } = enrollmentFixture(
    db,
    "roster",
  );
  event.status = "draft";
  await expect(importRows(upload(["email"], false))).rejects.toMatchObject({
    code: "conflict",
    message: expect.stringContaining("名单"),
  });
  await importRows();
  await expect(configure(false)).rejects.toMatchObject({ code: "conflict" });
  event.status = "published";
  await expect(service.destroy(host, event.id)).rejects.toMatchObject({ code: "conflict" });
  await expect(importRows(upload(["link"]))).rejects.toMatchObject({ code: "conflict" });
  expect(await overview()).toMatchObject({ methods: ["email"], total: 1, admits: true });
  expect(await enrollment()).toEqual({ configured: true, admits: true, ready: true });
  await service.credentials(host, event.id, "link");
  await importRows(upload(["link"]));
  expect((await overview()).methods).toEqual(["link"]);
});

it("仅名单草稿可以清空，普通活动重新导入不改旧用途", async () => {
  const { event, service, enrollment, importRows } = enrollmentFixture(db, "roster");
  event.status = "draft";
  await importRows();
  await service.destroy(host, event.id);
  expect((await enrollment()).configured).toBe(false);
  event.join_policy = "open";
  await importRows(upload(["email"], false));
  await importRows();
  expect((await enrollment()).admits).toBe(false);
});

it.each(["approval", "open"] as const)(
  "只填资料 + %s 不自动入场、不发职责，预填确认不替代报名",
  async (policy) => {
    const { event, service, admit, importRows, states } = enrollmentFixture(db, policy);
    await importRows(upload(["email"], false));
    if (policy === "approval") states.set(visitor, "pending");
    expect(await service.lookup(claimEmail.invite_code)).toMatchObject({ admits: false });
    const first = await service.claim(visitor, claimEmail);
    expect(first).toMatchObject({ state: "claimed", admitted: false, prefill: { name: "虚构林" } });
    await service.confirm(visitor, event.id, first.prefill!);
    expect(await service.claim(visitor, claimEmail)).toEqual(first);
    expect(admit).not.toHaveBeenCalled();
    expect(states.get(visitor)).toBe(policy === "approval" ? "pending" : undefined);
  },
);

it.each(["open", "approval", "roster"] as const)(
  "直通 + %s 入场一次，重复核验不补发职责，退出再来只恢复普通身份",
  async (policy) => {
    const { event, service, admit, importRows, states } = enrollmentFixture(db, policy);
    await importRows();
    if (policy === "approval") states.set(visitor, "pending");
    expect(await service.lookup(claimEmail.invite_code)).toMatchObject({ admits: true });
    expect(await service.claim(visitor, claimEmail)).toMatchObject({
      state: "claimed",
      admitted: true,
    });
    expect(admit).toHaveBeenCalledWith({
      event_id: event.id,
      user_id: visitor,
      duties: ["guest", "judge", "staff"],
    });
    expect((await service.claim(visitor, claimEmail)).admitted).toBe(true);
    expect(admit).toHaveBeenCalledTimes(1);
    states.set(visitor, "left");
    expect((await service.claim(visitor, claimEmail)).admitted).toBe(true);
    expect(admit).toHaveBeenLastCalledWith({ event_id: event.id, user_id: visitor, duties: [] });
  },
);

it("先填资料后改直通，重试可以入场，但没有补发职责", async () => {
  const { event, service, admit, configure, importRows } = enrollmentFixture(db, "approval");
  await importRows(upload(["email"], false));
  await service.claim(visitor, claimEmail);
  await configure(true);
  expect((await service.claim(visitor, claimEmail)).admitted).toBe(true);
  expect(admit).toHaveBeenCalledExactlyOnceWith({
    event_id: event.id,
    user_id: visitor,
    duties: [],
  });
});

it.each([true, false])("人工核验沿用当前名单用途，审批不重复发职责，直通为 %s", async (admits) => {
  const { event, service, admit, importRows, overview } = enrollmentFixture(db, "approval");
  await importRows(upload(["student"], admits));
  const claim = await service.claim(visitor, claimStudent);
  expect(claim).toMatchObject({ state: "awaiting", admitted: false, prefill: null });
  const entry = (await overview()).entries[0]!;
  await service.approve(host, event.id, entry.applications[0]!.id);
  expect(await service.mine(visitor, event.id)).toMatchObject({
    state: "claimed",
    prefill: { name: "虚构林" },
  });
  await expect(service.approve(host, event.id, entry.applications[0]!.id)).rejects.toMatchObject({
    code: "conflict",
  });
  if (admits)
    expect(admit).toHaveBeenCalledExactlyOnceWith({
      event_id: event.id,
      user_id: visitor,
      duties: ["guest"],
    });
  else expect(admit).not.toHaveBeenCalled();
});

it.each([true, false])("移出、活动结束、未发布都不能通过名单，直通为 %s", async (admits) => {
  const { event, service, admit, importRows, overview, states } = enrollmentFixture(db);
  await importRows(upload(["email"], admits));
  states.set(visitor, "removed");
  await expect(service.claim(visitor, claimEmail)).rejects.toMatchObject({ code: "forbidden" });
  event.ends_at = past;
  await expect(service.claim(second, claimEmail)).rejects.toMatchObject({ code: "gone" });
  event.ends_at = null;
  event.status = "draft";
  await expect(service.claim(second, claimEmail)).rejects.toMatchObject({ code: "not_found" });
  expect((await overview()).claimed).toBe(0);
  expect(admit).not.toHaveBeenCalled();
});

it("等待人工核对期间被移出或活动结束，管理者不能放行", async () => {
  const { event, service, admit, importRows, overview, states } = enrollmentFixture(db);
  await importRows(upload(["student"]));
  await service.claim(visitor, claimStudent);
  const entry = (await overview()).entries[0]!;
  states.set(visitor, "removed");
  await expect(service.approve(host, event.id, entry.applications[0]!.id)).rejects.toMatchObject({
    code: "forbidden",
  });
  states.clear();
  event.ends_at = past;
  await expect(service.approve(host, event.id, entry.applications[0]!.id)).rejects.toMatchObject({
    code: "gone",
  });
  expect((await overview()).awaiting).toBe(1);
  expect(admit).not.toHaveBeenCalled();
});

it("并发重试只占一行、只发一次职责，另一人拿不到预填", async () => {
  const { service, admit, importRows, overview } = enrollmentFixture(db);
  await importRows();
  const results = await Promise.all([
    service.claim(visitor, claimEmail),
    service.claim(visitor, claimEmail),
  ]);
  for (const result of results) expect(result).toMatchObject({ state: "claimed", admitted: true });
  expect(await service.claim(second, claimEmail)).toMatchObject({
    state: "not_found",
    admitted: false,
    prefill: null,
  });
  expect((await overview()).claimed).toBe(1);
  expect(admit).toHaveBeenCalledTimes(1);
});

it("报名服务拒绝后恢复原名单行，允许本人重试", async () => {
  const { service, admit, importRows, overview } = enrollmentFixture(db);
  await importRows();
  admit.mockRejectedValueOnce(new AppError("forbidden", "已移出"));
  await expect(service.claim(visitor, claimEmail)).rejects.toMatchObject({ code: "forbidden" });
  expect((await overview()).claimed).toBe(0);
  expect(await service.claim(visitor, claimEmail)).toMatchObject({
    state: "claimed",
    admitted: true,
  });
});

it("活动服务给出的最新规则生效，提交失败仍释放，凭据只用于当前请求", async () => {
  const { events, event, configure, importRows, overview } = enrollmentFixture(db);
  await importRows();
  const reserved = crypto.randomUUID();
  events.beginRosterChange.mockResolvedValueOnce({
    token: reserved,
    event: { ...event, join_policy: "roster" },
  });
  await expect(configure(false)).rejects.toMatchObject({ code: "conflict" });
  expect(events.finishRosterChange).toHaveBeenLastCalledWith({
    event_id: event.id,
    token: reserved,
  });
  expect((await overview()).admits).toBe(true);
});

it.each([0, 1])("取得互斥时已到截止或超时 %i 毫秒，不落库并释放", async (extra) => {
  const { events, importRows, enrollment, event } = enrollmentFixture(db);
  const start = 9_000.000009;
  const monotonic = vi.spyOn(performance, "now").mockReturnValue(start);
  events.beginRosterChange.mockImplementationOnce(async () => {
    monotonic.mockReturnValue(start + 30_000 + extra);
    return { token: crypto.randomUUID(), event };
  });
  try {
    await expect(importRows()).rejects.toMatchObject({ code: "conflict" });
    expect(events.finishRosterChange).toHaveBeenCalledTimes(1);
    expect((await enrollment()).configured).toBe(false);
  } finally {
    monotonic.mockRestore();
  }
});

it("释放遇到短暂错误重试相同凭据，持续失败时提示稍后核对结果", async () => {
  const { events, importRows, configure, overview } = enrollmentFixture(db);
  const unavailable = new AppError("unavailable", "暂时无法释放");
  events.finishRosterChange.mockRejectedValueOnce(unavailable);
  await importRows();
  expect(events.finishRosterChange.mock.calls[0]).toEqual(events.finishRosterChange.mock.calls[1]);
  events.finishRosterChange.mockRejectedValue(unavailable);
  await expect(configure(false)).rejects.toMatchObject({
    code: "unavailable",
    message: expect.stringContaining("稍后"),
  });
  expect((await overview()).admits).toBe(false);
});

it("已结束的仅名单活动仍可按要求清理", async () => {
  const { event, service, enrollment, importRows } = enrollmentFixture(db, "roster");
  await importRows();
  event.ends_at = past;
  await service.destroy(host, event.id);
  expect((await enrollment()).configured).toBe(false);
});

it("只填资料不会隐藏已在场身份，也不会重复授予职责", async () => {
  const { service, states, admit, importRows } = enrollmentFixture(db);
  states.set(visitor, "active");
  await importRows(upload(["email"], false));
  expect(await service.claim(visitor, claimEmail)).toMatchObject({
    state: "claimed",
    admitted: true,
  });
  expect(admit).not.toHaveBeenCalled();
});

it("两个账号同时核验一行，只给归属人预填和入场", async () => {
  const { service, admit, importRows } = enrollmentFixture(db);
  await importRows();
  const results = await Promise.all(
    [visitor, second].map((user) => service.claim(user, claimEmail)),
  );
  expect(results.filter((result) => result.admitted)).toHaveLength(1);
  expect(results.filter((result) => result.prefill)).toHaveLength(1);
  expect(admit).toHaveBeenCalledTimes(1);
});
