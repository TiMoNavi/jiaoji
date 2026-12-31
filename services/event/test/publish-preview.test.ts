import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { AppError } from "@jiaoji/server";
import {
  defaultTemplateId,
  eventTemplate,
  startingTemplates,
  type ExpectedRegistration,
  type JoinPolicy,
  type PublishPreview,
} from "@jiaoji/schema";
import { events } from "../src/db";
import type { Transaction } from "../src/service/types";
import { admin, owner, peer, phaseServer } from "./fixtures/phase-app";
import { times } from "./fixtures/phase-samples";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
const preset = async () => ({ created: false, activities: [], issues: [] });
const enrollment = async () => ({ configured: true, admits: true, ready: true });
const verifyRegistration = vi.fn(
  async (_tx: Transaction, _id: string, _registration: ExpectedRegistration) => {},
);
const clock = () => new Date(times.before);
let server: ReturnType<typeof phaseServer>;

beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
  server = phaseServer(db, clock, {
    activities: { applyPreset: preset, presetStatus: preset, copyConfiguration: preset },
    rosters: { enrollment, verifyRegistration },
  });
}, 60000);
beforeEach(() => vi.clearAllMocks());
afterAll(async () => memory?.pg.close());

async function draft(join_policy: JoinPolicy = "open") {
  const request_id = randomUUID();
  const template_id = defaultTemplateId;
  const info = {
    title: "纸桥工坊",
    time_pending: true,
    location: "地点待定",
    highlights: [{ title: "手工", text: "纸桥" }],
    notes: ["带纸", "带笔"],
  };
  const event = await server.service.create(owner, {
    ...info,
    join_policy,
    request_id,
    template_id,
    kind: eventTemplate(template_id).kind,
  });
  const preview: PublishPreview = {
    expected_user_id: owner,
    request_id,
    template_id,
    join_policy,
    info: event.info,
    registration: {
      form_version: join_policy === "approval" ? 1 : 0,
      roster_receipt: join_policy === "roster" ? randomUUID() : null,
    },
  };
  return { id: event.id, preview, path: event.id + "/publish" };
}

it.each(["open", "approval", "roster"] as const)(
  "预览发布 %s 在同一事务核对原稿和报名资料，重试不换邀请码",
  async (policy) => {
    const { id, preview, path } = await draft(policy);
    preview.info.highlights = [{ text: "纸桥", title: "手工" }];
    verifyRegistration.mockImplementationOnce(async (tx, eventId, registration) => {
      const [row] = await tx.select().from(events).where(eq(events.id, eventId));
      expect(row).toMatchObject({ status: "draft", id, inviteCode: null });
      expect(registration).toEqual(preview.registration);
    });
    const first = await server.call(owner, "POST", path, preview);
    expect(first.status).toBe(200);
    const response = await first.json();
    expect(response).toMatchObject({ id, status: "published", code: expect.any(String) });
    const retry = await server.call(owner, "POST", path, preview);
    expect(await retry.json()).toEqual(response);
    expect(verifyRegistration).toHaveBeenCalledTimes(2);
  },
);

it("旧管理页空请求照常发布，空对象、空值或不完整预览不能降级", async () => {
  const { path, preview } = await draft();
  for (const bad of [null, {}, { ...preview, registration: undefined }, { ...preview, rows: [] }]) {
    const response = await server.call(owner, "POST", path, bad);
    expect(response.status).toBe(422);
  }
  expect((await server.call(owner, "POST", path)).status).toBe(200);
  expect(verifyRegistration).not.toHaveBeenCalled();
});

it.each([false, true])("核对本人、草稿、完整资料、模板和谁能来，已发布 = %s", async (live) => {
  const { path, id, preview } = await draft();
  if (live) await server.service.publish(owner, id);
  const send = (change: Partial<PublishPreview>, user = owner) =>
    server.call(user, "POST", path, { ...preview, ...change });
  expect((await send({ expected_user_id: admin })).status).toBe(403);
  expect((await send({ expected_user_id: admin }, admin)).status).toBe(403);
  expect((await send({ expected_user_id: peer }, peer)).status).toBe(404);
  const other = startingTemplates.find((template) => template.id !== preview.template_id)!;
  for (const change of [
    { request_id: randomUUID() },
    { template_id: other.id },
    { join_policy: "approval" as const },
    { info: { ...preview.info, waitlist_enabled: false } },
    { info: { ...preview.info, notes: ["带笔", "带纸"] } },
    { info: { ...preview.info, highlights: [{ title: "手工", text: "纸船" }] } },
  ])
    expect((await send(change)).status).toBe(409);
  expect(verifyRegistration).not.toHaveBeenCalled();
  expect((await server.service.get(owner, id)).status).toBe(live ? "published" : "draft");
});

it("另一页在最后一刻改了资料、暂停或设置截止时间，原预览不能发布", async () => {
  for (const edit of [
    { title: "新活动名称" },
    { registration_paused: true },
    { join_deadline: times.before },
    { join_policy: "approval" as const },
  ]) {
    const { id, preview, path } = await draft();
    await server.service.update(owner, id, edit);
    expect((await server.call(owner, "POST", path, preview)).status).toBe(409);
    expect(await server.service.get(owner, id)).toMatchObject({ status: "draft", code: null });
  }
  expect(verifyRegistration).not.toHaveBeenCalled();
});

it("无核对能力、读取失败、问卷或名单冲突均保留草稿，已发布也拒绝过期回执", async () => {
  const { id, preview, path } = await draft("roster");
  const incomplete = phaseServer(db, clock, { rosters: { enrollment } });
  expect((await incomplete.call(owner, "POST", path, preview)).status).toBe(503);
  verifyRegistration.mockRejectedValueOnce(new Error("无法读取"));
  expect((await server.call(owner, "POST", path, preview)).status).toBe(503);
  const conflict = new AppError("conflict", "名单已变化");
  verifyRegistration.mockRejectedValueOnce(conflict);
  expect((await server.call(owner, "POST", path, preview)).status).toBe(409);
  expect(await server.service.get(owner, id)).toMatchObject({ status: "draft", code: null });
  const live = await server.service.publish(owner, id, preview);
  verifyRegistration.mockRejectedValueOnce(conflict);
  expect((await server.call(owner, "POST", path, preview)).status).toBe(409);
  expect(await server.service.get(owner, id)).toMatchObject({
    status: "published",
    code: live.code,
  });
});
