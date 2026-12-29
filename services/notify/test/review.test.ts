import { createHash, randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { NOTIFY_DELIVERY, NOTIFY_INTERNAL, NOTIFY_READ } from "@jiaoji/schema";
import { createApp } from "@jiaoji/server";
import { internalGuard, internalHandler } from "@jiaoji/service-kit";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createNotifyModule } from "../src";
import { createNotifyService } from "../src/service";
import { fixture } from "./fixture";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(() => memory?.pg.close());

async function queued(kind: "introduction" | "introduction_result" = "introduction") {
  const state = fixture(db);
  const { first, event, request, queue, sources } = state;
  const person = { user_id: first, event_id: event };
  const target = { kind, target_id: request.target_id, version: request.version };
  const source_id = "existing:" + randomUUID();
  await queue({ ...request, kind, recipient_ids: [first] }, source_id);
  const { internal, flush } = createNotifyService(db, sources);
  expect(await flush()).toBe(0);
  const { job } = await internal.deliveryCandidate({});
  expect(job).toEqual({ ...person, ...target, source_id, revision: 0 });
  return { ...state, internal, flush, person, target, job: job! };
}

it("旧任务由联系服务逐条核实，错配、并发和重放不会错投或重复投递", async () => {
  const { internal, job, second, person, target, sources } = await queued();
  const mismatches = [
    { user_id: second },
    { event_id: randomUUID() },
    { source_id: randomUUID() },
    { target_id: randomUUID() },
    { version: job.version + 1 },
    { revision: job.revision + 1 },
    { kind: "introduction_result" as const },
  ];
  const answer = { ...job, status: "available" as const };
  for (const mismatch of mismatches) await internal.settleDelivery({ ...answer, ...mismatch });
  expect(await internal.deliveryCandidate({})).toEqual({ job });
  await Promise.all([internal.settleDelivery(answer), internal.settleDelivery(answer)]);
  const [item] = (await internal.page({ ...person, confirmed: [target] })).items;
  expect(item?.kind).toBe(target.kind);
  await internal.settleDelivery(answer);
  expect(await internal.deliveryCandidate({})).toEqual({ job: null });
  expect(await internal.targets(person)).toEqual({ targets: [target] });
  expect(await internal.targets({ ...person, user_id: second })).toEqual({ targets: [] });
  expect(sources.notificationTarget).not.toHaveBeenCalled();
});

it("暂时失败只延后本条，旧答复不能覆盖新一轮，也不影响其他类型投递", async () => {
  const { internal, job, person, time, queue, flush } = await queued("introduction_result");
  await internal.settleDelivery({ ...job, status: "retry" });
  await queue();
  expect(await flush()).toBe(1);
  expect(await internal.deliveryCandidate({})).toEqual({ job: null });
  time.now += 60_000;
  const next = { ...job, revision: job.revision + 1 };
  await internal.settleDelivery({ ...job, status: "available" });
  expect(await internal.deliveryCandidate({})).toEqual({ job: next });
  await internal.settleDelivery({ ...next, status: "expired" });
  expect(await internal.deliveryCandidate({})).toEqual({ job: null });
  expect(await internal.summary(person)).toMatchObject({
    items: [{ kind: "team_request" }],
    unread_count: 1,
  });
});

it("暂时缺少核验结果不丢弃队列，恢复后重新核实", async () => {
  const { service, sources, request, first, event, time, publish } = fixture(db);
  const verify = sources.notificationTarget;
  sources.notificationTarget = undefined;
  await publish({ ...request, kind: "introduction", recipient_ids: [first] });
  expect(await service.internal.targets({ user_id: first, event_id: event })).toEqual({
    targets: [],
  });
  sources.notificationTarget = verify;
  time.now += 60_000;
  expect(await service.flush()).toBe(1);
  expect((await service.summary(first, event)).unread_count).toBe(1);
  expect(await service.flush()).toBe(0);
});

it.each(["removed", "deleting", "deleted", "unpublished"] as const)(
  "拉取后发生 %s，核验通过也不可再发",
  async (reason) => {
    const {
      internal,
      job,
      members,
      first,
      event,
      deleting,
      consume,
      sources,
      person,
      request,
      flush,
    } = await queued("introduction_result");
    if (reason === "removed") members.set(first, "removed");
    if (reason === "deleting") {
      deleting.add(first);
      await consume("account.deletion_requested", {
        user_id: first,
        requested_at: request.occurred_at,
      });
    }
    if (reason === "deleted") await consume("event.deleted", { event_id: event });
    const original = sources.events.gates;
    if (reason === "unpublished") sources.events.gates = async () => ({ events: [] });
    await internal.settleDelivery({ ...job, status: "available" });
    await flush();
    members.set(first, "active");
    deleting.clear();
    sources.events.gates = original;
    expect(await internal.deliveryCandidate({})).toEqual({ job: null });
    expect(await internal.summary(person)).toEqual({ items: [], unread_count: 0 });
  },
);

it("只让入口看到当前收件人的核验清单，缺少、错版或失效的确认不能展示或打开申请", async () => {
  const { internal, job, person, second, first, target, members } = await queued();
  await internal.settleDelivery({ ...job, status: "available" });
  const { targets: confirmed } = await internal.targets(person);
  const { items } = await internal.page({ ...person, confirmed });
  const id = items[0]!.id;
  const other = { ...person, id, user_id: second };
  await expect(internal.targets(other)).rejects.toMatchObject({ code: "not_found" });
  await expect(internal.open({ ...other, confirmed })).rejects.toMatchObject({ code: "not_found" });
  expect(await internal.summary(person)).toEqual({ items: [], unread_count: 0 });
  for (const invalid of [
    [],
    [{ ...target, version: 2 }],
    [{ ...target, kind: "introduction_result" as const }],
  ]) {
    const input = { ...person, confirmed: invalid };
    expect(await internal.page(input)).toMatchObject({ items: [], unread_count: 0 });
    expect(await internal.open({ ...input, id })).toMatchObject({ status: "expired" });
  }
  expect(JSON.stringify(items)).not.toContain(target.target_id);
  members.set(first, "removed");
  expect(await internal.targets({ ...person, id })).toEqual({ targets: [] });
  expect(await internal.summary({ ...person, confirmed })).toEqual({ items: [], unread_count: 0 });
  expect(await internal.open({ ...person, id, confirmed })).toMatchObject({ status: "forbidden" });
});

it("申请回应只留历史摘要，打开时仍须实时核实原收件人与原版本", async () => {
  const { internal, job, person, target } = await queued("introduction_result");
  await internal.settleDelivery({ ...job, status: "available" });
  expect(await internal.targets(person)).toEqual({ targets: [] });
  const { items } = await internal.summary(person);
  const input = { ...person, id: items[0]!.id };
  expect(await internal.targets(input)).toEqual({ targets: [target] });
  expect(await internal.open({ ...input, confirmed: [] })).toMatchObject({ status: "expired" });
  expect(await internal.open({ ...input, confirmed: [target] })).toEqual({
    status: "available",
    target: { ...target, event_id: person.event_id },
  });
});

it("入口只能读，联系服务只能核投递，共享令牌与旧公开读取地址不可绕过", async () => {
  const { sources, event, first } = fixture(db);
  const origin = "https://workshop.test";
  const { register, internal } = createNotifyModule(db, async () => first, origin, sources);
  const { app } = createApp([register]);
  const path = "/api/events/" + event + "/notifications";
  expect((await app.request(path)).status).toBe(404);
  expect((await app.request(path + "/" + randomUUID() + "/open")).status).toBe(404);
  const token = randomUUID();
  const hash = createHash("sha256").update(token).digest("hex");
  const callers = { api: hash, contact: hash, match: hash };
  const contract = { ...NOTIFY_INTERNAL, ...NOTIFY_READ, ...NOTIFY_DELIVERY };
  const input = { user_id: first, event_id: event };
  async function call(method: string, name: string, payload: object) {
    const auth = name ? { token, callers } : { token };
    const handler = internalHandler(contract, internal, internalGuard("notify", "api", auth));
    const headers = { Authorization: "Bearer " + (name ? name + "." : "") + token };
    const request = new Request(origin, { method: "POST", headers, body: JSON.stringify(payload) });
    return (await handler(method, request)).status;
  }
  expect(await call("targets", "api", input)).toBe(200);
  expect(await call("deliveryCandidate", "contact", {})).toBe(200);
  for (const method of Object.keys(NOTIFY_DELIVERY))
    for (const name of ["api", "match", ""]) expect(await call(method, name, {})).toBe(401);
  for (const method of Object.keys({ ...NOTIFY_READ, ...NOTIFY_INTERNAL }))
    for (const name of ["contact", "match", ""]) expect(await call(method, name, input)).toBe(401);
});
