import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { NotificationOpen, type DirectNotificationKind } from "@jiaoji/schema";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { serviceFixture, type CheckTarget } from "./app";
import { fixture } from "./fixture";

let database: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  database = await createTestDb();
  db = database.db as unknown as Db;
}, 60_000);
afterAll(async () => database?.pg.close());

async function inbox(kind: DirectNotificationKind, check: CheckTarget) {
  const { first, second, service, publish, request, event } = fixture(db);
  const item = { ...request, kind, recipient_ids: [first] };
  await publish(item);
  const { id } = (await service.page(first, event)).items[0]!;
  const { app, replies } = serviceFixture(db, first, event, check);
  const root = "/api/events/" + event + "/notifications";
  const headers = { Cookie: "session=fictional" };
  const open = () => app.request(root + "/" + id + "/open", { headers });
  const target = { event_id: event, kind, target_id: item.target_id, version: item.version };
  return { open, id, first, second, event, app, replies, service, root, headers, target };
}

it.each([
  ["announcement", "event"],
  ["schedule", "activity"],
  ["activity_update", "activity"],
  ["team_request", "activity"],
  ["team_result", "activity"],
  ["introduction", "contact"],
  ["introduction_result", "contact"],
] as const)(
  "%s 打开前只向 %s 核实本人、本场及版本，且不会顺带标已读",
  async (kind, serviceName) => {
    const check = vi.fn<CheckTarget>(() => Response.json({ available: true, body: "私密原因" }));
    const { first, event, open, target, service } = await inbox(kind, check);
    const response = await open();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "available", target });
    expect(check).toHaveBeenCalledTimes(1);
    expect(check).toHaveBeenCalledWith(
      serviceName,
      { ...target, user_id: first },
      expect.anything(),
    );
    expect(check.mock.calls[0]![2].signal).toBeDefined();
    expect((await service.summary(first, event)).unread_count).toBe(1);
  },
);

it.each(["event", "activity"])(
  "举报结果可由 %s 对应的业务记录证明，不能由前端指定来源",
  async (owner) => {
    const check = vi.fn<CheckTarget>((service) => Response.json({ available: service === owner }));
    const { open, target, first } = await inbox("report_result", check);
    expect(NotificationOpen.parse(await (await open()).json())).toEqual({
      status: "available",
      target,
    });
    expect(check).toHaveBeenCalledWith(owner, { ...target, user_id: first }, expect.anything());
    if (owner === "event") expect(check).toHaveBeenCalledTimes(1);
  },
);

it("无权或失效的举报结果不回传目标、原因或对方身份", async () => {
  const check = vi.fn<CheckTarget>(() => Response.json({ available: false, message: "私密详情" }));
  const { open, target, first } = await inbox("report_result", check);
  const body = NotificationOpen.parse(await (await open()).json());
  expect(body).toMatchObject({ status: "expired", message: expect.stringContaining("活动") });
  expect(JSON.stringify(body)).not.toMatch(
    new RegExp([first, target.target_id, "私密详情"].join("|")),
  );
  expect(check.mock.calls.map(([name]) => name).sort()).toEqual(["activity", "event"]);
});

it("举报复验一端未确认、另一端超时，返回可重试错误而非失效或内部信息", async () => {
  const check: CheckTarget = async (name) => {
    if (name === "activity") throw new DOMException("私密详情", "TimeoutError");
    return Response.json({ available: false });
  };
  const { open, target } = await inbox("report_result", check);
  const response = await open();
  expect(response.status).toBe(503);
  const text = await response.text();
  expect(text).toContain("重试");
  expect(text).not.toMatch(new RegExp([target.target_id, "私密详情", "TimeoutError"].join("|")));
});

it("被移出、重入或目标失效时不沿用已读前的授权；别人的旧链接不能触发探测", async () => {
  let valid = true;
  const check = vi.fn<CheckTarget>(() => Response.json({ available: valid }));
  const { open, target, replies, id, service, first, second, event } = await inbox(
    "team_request",
    check,
  );
  await expect(service.open(second, event, id)).rejects.toMatchObject({ code: "not_found" });
  await expect(service.open(first, randomUUID(), id)).rejects.toMatchObject({ code: "not_found" });
  expect(check).not.toHaveBeenCalled();
  await service.read(first, event, id);
  expect(await (await open()).json()).toEqual({ status: "available", target });
  const path = "/internal/signup/membership";
  const member = replies[path] as { member: { state: string } };
  member.member.state = "removed";
  expect(await (await open()).json()).toMatchObject({ status: "forbidden" });
  expect(check).toHaveBeenCalledTimes(1);
  member.member.state = "active";
  valid = false;
  expect(await (await open()).json()).toMatchObject({ status: "expired" });
  expect(check).toHaveBeenCalledTimes(2);
  expect((await service.page(first, event)).unread_count).toBe(0);
});
it("广场不可用时活动板块仍可独立确认本人举报结果", async () => {
  const check: CheckTarget = async (name) => {
    if (name === "event") throw new DOMException("暂不可用", "TimeoutError");
    return Response.json({ available: true });
  };
  const { open, target } = await inbox("report_result", check);
  expect(await (await open()).json()).toEqual({ status: "available", target });
});

it("目标服务返回不完整结果时只提示重试，不泄露申请与联系方式", async () => {
  const check: CheckTarget = () =>
    Response.json({ available: "未知", contact: "私密联系", note: "申请理由" });
  const { open } = await inbox("introduction", check);
  const response = await open();
  expect(response.status).toBe(503);
  const body = await response.text();
  expect(body).toContain("重试");
  expect(body).not.toMatch(/私密联系|申请理由/);
});

it.each(["introduction", "introduction_result"] as const)(
  "%s 队列恢复时须核验本人和最新版本，已处理的记录不发旧提醒",
  async (kind) => {
    const { first, second, request, service, sources, event, publish } = fixture(db);
    const input = { ...request, kind, recipient_ids: [first] };
    const verify = vi.fn(async () => ({ available: false }));
    sources.notificationTarget = verify;
    await publish(input);
    expect(verify).toHaveBeenCalledWith({
      event_id: event,
      user_id: first,
      kind,
      target_id: input.target_id,
      version: input.version,
    });
    expect((await service.summary(first, event)).items).toEqual([]);
    verify.mockResolvedValue({ available: true });
    await publish({ ...input, version: 2 });
    expect(verify).toHaveBeenCalledTimes(2);
    expect((await service.summary(first, event)).unread_count).toBe(1);
    verify.mockClear();
    await publish({ ...input, version: 3, recipient_ids: [first, second] });
    expect(verify).not.toHaveBeenCalled();
    expect((await service.summary(second, event)).unread_count).toBe(0);
  },
);

it("介绍服务断开时保留单收件人任务，重试时重新查询授权", async () => {
  const { first, event, publish, request, service, sources, time } = fixture(db);
  const verify = vi.fn(async () => ({ available: true })).mockRejectedValueOnce(Error("offline"));
  sources.notificationTarget = verify;
  const input = { ...request, kind: "introduction" as const, recipient_ids: [first] };
  await publish(input);
  expect((await service.summary(first, event)).unread_count).toBe(0);
  time.now += 60_000;
  expect(await service.flush()).toBe(1);
  expect(verify).toHaveBeenCalledTimes(2);
  expect((await service.summary(first, event)).unread_count).toBe(1);
  expect(await service.flush()).toBe(0);
});
