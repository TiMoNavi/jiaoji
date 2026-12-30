import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { createTestDb } from "@jiaoji/db/testing";
import type { Db } from "@jiaoji/db";
import { type ActivityPresetStatus, defaultTemplateId, OwnedEvent } from "@jiaoji/schema";
import { admin, owner, peer, phaseServer } from "./fixtures/phase-app";
import { riverStudio, slots, times } from "./fixtures/phase-samples";
import { drafts } from "./fixtures/preset-drafts";
import { events } from "../src/db";
import { checkInitialDraft, lockedBrief } from "../src/service/enrollment";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
const status: ActivityPresetStatus = { created: false, activities: [], issues: [] };
const activities = {
  applyPreset: vi.fn(async () => status),
  presetStatus: vi.fn(async () => status),
  copyConfiguration: vi.fn(async () => status),
};
const copyRegistrationForm = vi.fn(async () => ({}));
const found = vi.fn(async () => ({}));
const makeServer = () =>
  phaseServer(db, () => new Date(times.before), {
    activities,
    found,
    rosters: {
      enrollment: async () => ({ configured: false, admits: false, ready: false }),
      copyRegistrationForm,
    },
  });
let server: ReturnType<typeof makeServer>;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
  server = makeServer();
}, 60000);
beforeEach(() => vi.clearAllMocks());
afterAll(async () => memory?.pg.close());

async function start(body: unknown) {
  const response = await server.call(owner, "POST", "", body);
  expect(response.status).toBe(201);
  return OwnedEvent.parse(await response.json());
}

it("仅交活动类别的旧学术场沿用整场签到，后台和现场都不强制分场", async () => {
  const { service } = server;
  const { id } = await service.create(owner, { ...riverStudio, kind: "academic" });
  expect(await service.setup(owner, id)).toMatchObject({ template_id: "academic" });
  expect(activities.presetStatus).toHaveBeenCalledWith({
    event_id: id,
    user_id: owner,
    template_id: defaultTemplateId,
  });
  await service.publish(owner, id);
  expect(await service.gates({ event_ids: [id] })).toMatchObject([{ template_id: null }]);
});

it("写入三屏报名资料前锁内核对原账号、草稿和新建请求", async () => {
  const request_id = randomUUID();
  const { id } = await start({ ...riverStudio, template_id: "hackathon", request_id });
  const initial = { expected_user_id: owner, user_id: owner, request_id };
  const read = (guard = initial) => db.transaction((tx) => lockedBrief(tx, id, undefined, guard));
  await expect(read()).resolves.toMatchObject({ status: "draft" });
  const [original] = await db.select().from(events).where(eq(events.id, id));
  expect(() =>
    checkInitialDraft(original!, admin, { ...initial, expected_user_id: admin }),
  ).toThrow("创建活动时的账号");
  for (const change of [
    { setupPending: true },
    { setupSourceId: randomUUID() },
    { templateId: null },
  ])
    expect(() => checkInitialDraft({ ...original!, ...change }, owner, initial)).toThrow("原活动");
  await expect(read({ ...initial, user_id: admin })).rejects.toMatchObject({ code: "forbidden" });
  await expect(read({ ...initial, expected_user_id: admin })).rejects.toMatchObject({
    code: "forbidden",
  });
  await expect(read({ ...initial, request_id: randomUUID() })).rejects.toMatchObject({
    code: "conflict",
  });
  await server.service.publish(owner, id);
  await expect(read()).rejects.toMatchObject({ code: "conflict" });
});

it.each(drafts)(
  "模板 %s 的报名、时段、成员、发帖、相册和私密需要各自生效",
  async (
    template_id,
    title,
    join_policy,
    people_visibility,
    posting,
    enabled,
    roster,
    needs_visibility,
  ) => {
    const request_id = randomUUID();
    const input = { template_id, title, request_id };
    const draft = await start(input);
    expect(draft).toMatchObject({
      status: "draft",
      kind: template_id === "academy" ? "custom" : template_id,
      join_policy,
      people_visibility,
      settings: { plaza: { posting, enabled: true }, album: { enabled } },
    });
    const { id } = draft;
    expect(activities.applyPreset).toHaveBeenCalledWith({
      event_id: id,
      user_id: owner,
      template_id,
    });
    const phases = await server.service.phases(owner, id);
    expect(phases.phases.map((p) => p.id)).toEqual(slots[template_id]);
    const config = await server.call(admin, "GET", id + "/setup");
    expect(await config.json()).toMatchObject({
      template_id,
      state: "ready",
      defaults: { roster, needs_visibility },
    });
    expect((await server.call(peer, "GET", id + "/setup")).status).toBe(404);
    await server.service.update(admin, id, { title: "手工修改" });
    expect(await start(input)).toMatchObject({ id, info: { title: "手工修改" } });
    expect(activities.applyPreset).toHaveBeenCalledTimes(1);
  },
);

it("可选板块未设置仍能发布，准备提示留在管理页，不能偷偷改类别", async () => {
  const draft = await start({ ...riverStudio, template_id: "hackathon", request_id: randomUUID() });
  const { id } = draft;
  activities.presetStatus.mockResolvedValueOnce({
    ...status,
    issues: [
      { activity_id: randomUUID(), kind: "schedule", field: "items", message: "请先填写日程" },
    ],
  });
  expect(await server.service.publish(owner, id)).toMatchObject({ status: "published" });
  expect(activities.presetStatus).not.toHaveBeenCalled();
  expect((await server.service.setup(owner, id)).issues).toMatchObject([{ field: "items" }]);
  await expect(server.service.update(owner, id, { kind: "forum" })).rejects.toMatchObject({
    code: "conflict",
  });
  expect(await server.service.publish(owner, id)).toMatchObject({ status: "published" });
  expect((await server.call(owner, "POST", id + "/setup/resume")).status).toBe(409);
});

it("模板操作编号不能换模板重用，且不把自定义档案当成学院", async () => {
  const request_id = randomUUID();
  const draft = await start({ request_id, template_id: "academy" });
  expect((await server.call(owner, "POST", "", { request_id, template_id: "custom" })).status).toBe(
    409,
  );
  expect((await server.call(owner, "POST", "", { template_id: "academy" })).status).toBe(422);
  expect(
    (
      await server.call(owner, "POST", "", {
        template_id: "academy",
        request_id: randomUUID(),
        kind: "forum",
      })
    ).status,
  ).toBe(422);
  await expect(server.service.publish(owner, draft.id)).rejects.toMatchObject({
    code: "validation_failed",
  });
});

it("一个操作号并发重复只写一场，旧建场接口仍可直接使用", async () => {
  const plain = await start(riverStudio);
  expect(activities.applyPreset).not.toHaveBeenCalled();
  const input = { request_id: randomUUID(), template_id: "forum" };
  const [a, b] = await Promise.all([start(input), start(input)]);
  expect(a.id).toEqual(b.id);
  expect(a.id).not.toEqual(plain.id);
});

it("板块超时留下未发布草稿，重试先检查现状，不覆盖已经写好的板块", async () => {
  const input = { request_id: randomUUID(), template_id: "hackathon", ...riverStudio };
  activities.applyPreset.mockRejectedValueOnce(new Error("临时服务错误"));
  const blocked = await server.call(owner, "POST", "", input);
  expect(blocked.status).toBe(503);
  const { id } = await pendingDraft();
  expect((await server.call(owner, "POST", id + "/publish")).status).toBe(409);
  expect((await server.call(admin, "POST", id + "/setup/resume")).status).toBe(403);
  activities.presetStatus.mockResolvedValueOnce({
    ...status,
    activities: [{ id: randomUUID(), kind: "schedule", title: "日程", open: false, links: {} }],
  });
  expect((await start(input)).id).toBe(id);
  expect(activities.applyPreset).toHaveBeenCalledTimes(1);
});

async function pendingDraft() {
  const rows = (await db.select().from(events)).filter((r) => r.setupPending);
  expect(rows).toHaveLength(1);
  return rows[0]!;
}

async function sourceEvent() {
  const source = await start({
    ...riverStudio,
    organizer_name: "虚构讲者",
    announcement: "旧场通知",
    notes: ["说明"],
    join_policy: "approval",
  });
  await server.service.publish(owner, source.id);
  return source;
}

it("名单题复制失败时重试同一份草稿，旧场信息和凭据不延续，复制完成后不能再次套用", async () => {
  const source = await sourceEvent();
  const path = source.id + "/duplicate?request_id=" + randomUUID();
  copyRegistrationForm.mockRejectedValueOnce(new Error("暂时不可用"));
  expect((await server.call(owner, "POST", path)).status).toBe(503);
  const { id } = await pendingDraft();
  const copy = OwnedEvent.parse(await (await server.call(owner, "POST", path)).json());
  expect(copy).toMatchObject({
    id,
    status: "draft",
    code: null,
    join_policy: "approval",
    announcement: "",
    info: { starts_at: null, ends_at: null, organizer_name: "", notes: [], location: "" },
  });
  expect(copy.settings.poster_id).toBeUndefined();
  expect(activities.copyConfiguration).toHaveBeenCalledWith({
    source_event_id: source.id,
    event_id: id,
    user_id: owner,
    template_id: "hackathon",
  });
  expect(copyRegistrationForm).toHaveBeenCalledWith({
    source_event_id: source.id,
    event_id: id,
    user_id: owner,
  });
  expect((await server.call(owner, "POST", path)).status).toBe(201);
  expect(copyRegistrationForm).toHaveBeenCalledTimes(2);
  expect((await server.call(admin, "POST", path)).status).toBe(403);
  expect((await server.call(owner, "POST", source.id + "/duplicate?request_id=错误")).status).toBe(
    422,
  );
});

it("创建者资格登记短暂失败可原单恢复，不让管理员代替复制", async () => {
  const draft = await start(riverStudio);
  found.mockRejectedValueOnce(new Error("临时故障"));
  const path = draft.id + "/duplicate";
  expect((await server.call(owner, "POST", path)).status).toBe(503);
  const { id } = await pendingDraft();
  expect((await server.call(admin, "POST", path)).status).toBe(403);
  expect(OwnedEvent.parse(await (await server.call(owner, "POST", path)).json()).id).toBe(id);
  expect((await server.call(owner, "POST", id + "/setup/resume")).status).toBe(200);
  expect(activities.copyConfiguration).toHaveBeenCalledTimes(1);
});
