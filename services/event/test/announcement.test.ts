import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { OwnedEvent, startingTemplates, type EventEdit, type Membership } from "@jiaoji/schema";
import { events } from "../src/db";
import { createEventApi } from "../src/public";
import { admin, owner, peer, phaseServer } from "./fixtures/phase-app";
import { riverStudio, times } from "./fixtures/phase-samples";
import { plazaNotifications } from "./fixtures/plaza";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
const text = "纸桥小组请在白帆工坊内集合";
const secondHost = randomUUID();
const pending = randomUUID();
const waiting = randomUUID();
const states = new Map([
  [owner, "active"],
  [secondHost, "active"],
  [admin, "active"],
  [peer, "active"],
  [pending, "pending"],
  [waiting, "waitlisted"],
  [randomUUID(), "left"],
  [randomUUID(), "removed"],
  [randomUUID(), "unknown"],
]);
const guests = Array.from(states, ([id, state]) => ({ id, state })).filter(
  (guest) => guest.state !== "active",
);

beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60000);
afterAll(async () => memory?.pg.close());

function member(event_id: string, id: string): Membership | null {
  const state = states.get(id);
  if (!state || state === "unknown") return null;
  return {
    event_id,
    state,
    role: id === owner || id === secondHost ? "organizer" : "member",
    duties: id === admin ? ["admin"] : [],
    joined_at: null,
  };
}

async function fixture(input: EventEdit = {}) {
  const server = phaseServer(db, () => new Date(times.before), {
    membership: async ({ user_id, event_id }) => ({ member: member(event_id, user_id) }),
    memberships: async ({ user_id }) => ({ items: [member(eventId, user_id)!] }),
    counts: async ({ event_ids }) => ({
      items: event_ids.map((event_id) => ({ event_id, active: 2, pending: 1, waitlisted: 1 })),
    }),
    noticeMembers: async (_tx, _event, applicants) =>
      applicants ? [admin, peer, pending, waiting] : [admin, peer, peer],
  });
  const { service, plaza, call } = server;
  const eventId = (await service.create(owner, { ...riverStudio, ...input })).id;
  const published = await service.publish(owner, eventId);
  const api = createEventApi(service, plaza);
  const invite = async () => (await api.invite({ code: published.code! })).invite;
  const patch = (edit: EventEdit) => call(admin, "PATCH", eventId, edit);
  return { ...server, api, id: eventId, invite, patch, published };
}

it("只通知其他已报名的人，成员和助手仍能读，邀请与公开预览没有站内正文", async () => {
  const { id, service, published, invite, patch } = await fixture();
  expect(published.announcement_recipient_count).toBe(2);
  expect((await service.get(secondHost, id)).announcement_recipient_count).toBe(2);
  expect((await service.get(admin, id)).announcement_recipient_count).toBe(1);
  const response = await patch({ announcement: text, announcement_revision: 0 });
  expect(response.status).toBe(200);
  expect(OwnedEvent.parse(await response.json())).toMatchObject({
    announcement: text,
    announcement_revision: 1,
    announcement_public: false,
    announcement_recipient_count: 1,
  });
  expect(await plazaNotifications(memory, id)).toMatchObject([{ recipient_ids: [peer] }]);
  expect(await service.memberHome(peer, id)).toMatchObject({ announcement: text });
  expect(await service.hosts(peer, id)).toMatchObject({ announcement: text });
  expect(await invite()).toMatchObject({ announcement: "" });
  expect(JSON.stringify([await invite(), await service.context(id)])).not.toContain(text);
  expect((await invite())?.settings).not.toHaveProperty("announcement_public");
});

it.each(guests)("场外身份 $state 不能读通知或管理公告", async ({ id }) => {
  const event = await fixture({ announcement: text });
  const { service, api } = event;
  const input = { event_id: event.id, user_id: id };
  expect(await api.memberHome(input)).toEqual({ event: null });
  await expect(api.hosts(input)).rejects.toMatchObject({ code: "not_found" });
  await expect(service.get(id, event.id)).rejects.toMatchObject({ code: "not_found" });
  await expect(service.update(id, event.id, { announcement_public: true })).rejects.toMatchObject({
    code: "not_found",
  });
  expect(await event.invite()).toMatchObject({ announcement: "" });
});

it("公开范围可单独改，不重复提醒，旧通知仍可读，撤下后旧通知失效", async () => {
  const { id, service, invite, api } = await fixture();
  const change = (edit: EventEdit) => service.update(owner, id, edit);
  const initial = { announcement: text, announcement_revision: 0, announcement_public: false };
  await Promise.all([change(initial), change(initial)]);
  const published = { ...initial, announcement_revision: 1, announcement_public: true };
  await change(published);
  expect(await invite()).toMatchObject({ announcement: text });
  await expect(change(initial)).rejects.toMatchObject({ code: "conflict" });
  await expect(change(published)).resolves.toMatchObject({ announcement_revision: 2 });
  await change({ announcement_public: false, announcement_revision: 2 });
  expect(await invite()).toMatchObject({ announcement: "" });
  await expect(change(published)).rejects.toMatchObject({ code: "conflict" });
  const target = {
    kind: "announcement" as const,
    target_id: id,
    event_id: id,
    user_id: peer,
    version: 1,
  };
  expect(await api.notificationTarget(target)).toEqual({ available: true });
  await change({ announcement: "", announcement_revision: 3 });
  expect(await api.notificationTarget(target)).toEqual({ available: false });
  expect(await plazaNotifications(memory, id)).toMatchObject([{ recipient_ids: [admin, peer] }]);
});

it("旧公告没有范围时仍公开，改无关设置不改变范围，新正文不沿用上次的公开选择", async () => {
  const { id, service, invite } = await fixture();
  await db
    .update(events)
    .set({ announcement: text, announcementRevision: 7 })
    .where(eq(events.id, id));
  const old = await service.update(owner, id, { settings: { album: { enabled: false } } });
  expect(old).toMatchObject({ announcement_revision: 7, announcement_public: true });
  expect(await invite()).toMatchObject({ announcement: text });
  const edit = { announcement: "记得带纸", settings: { plaza: { enabled: false } } };
  await service.update(admin, id, edit);
  await service.update(owner, id, { settings: { album: { enabled: true } } });
  expect(await invite()).toMatchObject({ announcement: "" });
  expect(await service.get(owner, id)).toMatchObject({
    announcement_public: false,
    announcement_revision: 8,
    settings: { album: { enabled: true }, plaza: { enabled: false } },
  });
});

it("历史草稿未编辑就发布或重试都不公开原公告，成员可读，明确授权后才对外可见", async () => {
  const { service } = phaseServer(db, () => new Date(times.before));
  const { id } = await service.create(owner, riverStudio);
  await db
    .update(events)
    .set({ announcement: text, announcementRevision: 3 })
    .where(eq(events.id, id));
  const published = await service.publish(owner, id);
  const invite = () => service.invite(published.code!);
  expect(await invite()).toMatchObject({ announcement: "" });
  expect(await service.memberHome(owner, id)).toMatchObject({ announcement: text });
  expect(await service.publish(owner, id)).toMatchObject({
    announcement: text,
    announcement_public: false,
    announcement_revision: 3,
  });
  await service.update(owner, id, { announcement_public: true, announcement_revision: 3 });
  expect(await invite()).toMatchObject({ announcement: text });
  expect(await plazaNotifications(memory, id)).toEqual([]);
});

it.each([false, true])("历史草稿第一次编辑前只在场内显示，编辑确认公开为 %s", async (show) => {
  const { service } = phaseServer(db, () => new Date(times.before));
  const { id } = await service.create(owner, riverStudio);
  await db.update(events).set({ announcement: text }).where(eq(events.id, id));
  expect(await service.get(owner, id)).toMatchObject({ announcement_public: false });
  const edit = show ? { announcement_public: true } : { location: "河边教室" };
  await service.update(owner, id, edit);
  const { code } = await service.publish(owner, id);
  expect(await service.invite(code!)).toMatchObject({ announcement: show ? text : "" });
  expect(await plazaNotifications(memory, id)).toEqual([]);
});

it.each([true, false, undefined])(
  "模板创建时的公告公开选择为 %s，不将版本号交给页面指定",
  async (show) => {
    const preset = async () => ({ created: true, activities: [], issues: [] });
    const { service } = phaseServer(db, () => new Date(times.before), {
      activities: { applyPreset: preset, presetStatus: preset, copyConfiguration: preset },
    });
    const { id } = await service.create(owner, {
      title: "虚构手工活动",
      location: "白帆工坊",
      time_pending: true,
      join_policy: "open",
      template_id: startingTemplates[0]!.id,
      request_id: randomUUID(),
      announcement: text,
      announcement_public: show,
      announcement_revision: 99,
    });
    const published = await service.publish(owner, id);
    expect(published).toMatchObject({
      announcement_public: show === true,
      announcement_revision: 0,
    });
    expect(await service.invite(published.code!)).toMatchObject({ announcement: show ? text : "" });
    expect(await plazaNotifications(memory, id)).toEqual([]);
  },
);

it("只剩发送者本人时实际收件人数为零，公告仍可供后来报名的人查看", async () => {
  const { service } = phaseServer(db, () => new Date(times.before), {
    counts: async ({ event_ids }) => ({
      items: event_ids.map((event_id) => ({ event_id, active: 1, pending: 0 })),
    }),
    noticeMembers: async () => [admin],
  });
  const { id } = await service.create(owner, riverStudio);
  await service.publish(owner, id);
  const saved = await service.update(admin, id, { announcement: text });
  expect(saved.announcement_recipient_count).toBe(0);
  expect(await plazaNotifications(memory, id)).toEqual([]);
  expect(await service.memberHome(peer, id)).toMatchObject({ announcement: text });
});

it("交叉提交只允许一个新版本，旧请求不得捎带覆盖别的设置", async () => {
  const { id, service, patch, invite } = await fixture();
  const edit = { announcement: text, announcement_public: false, announcement_revision: 0 };
  const responses = await Promise.all([patch(edit), patch({ ...edit, announcement: "请带笔" })]);
  expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
  const current = await service.get(owner, id);
  const mixed = { ...edit, announcement: current.announcement, location: "旧地址" };
  expect((await patch(mixed)).status).toBe(409);
  expect(await invite()).toMatchObject({
    info: { location: riverStudio.location },
    announcement: "",
  });
  expect(await plazaNotifications(memory, id)).toHaveLength(1);
});

it("对话不能代发、公开或替主办方指定版本", async () => {
  const { id, service, invite } = await fixture({ announcement: text });
  for (const propose of [
    { announcement: "AI 新公告" },
    { announcement_public: true },
    { announcement_revision: 0 },
  ]) {
    await expect(service.chat(owner, id, randomUUID(), { propose })).rejects.toMatchObject({
      code: "forbidden",
    });
  }
  expect(await invite()).toMatchObject({ announcement: "" });
  expect(await plazaNotifications(memory, id)).toEqual([]);
});

it("取消后只有创建者保留管理与导出入口，管理员仍能看取消说明", async () => {
  const { id, service, call } = await fixture();
  expect((await service.mine(admin)).organized).toMatchObject([{ id, role: "organizer" }]);
  await service.cancel(owner, id, { confirm: true, reason: "场地临时关闭" });
  expect((await service.mine(owner)).organized).toMatchObject([{ id, role: "organizer" }]);
  expect((await service.get(owner, id)).is_owner).toBe(true);
  for (const user of [admin, secondHost, peer, pending, waiting]) {
    expect(await service.mine(user)).toMatchObject({
      organized: [],
      joined: [{ id, status: "cancelled", role: "member" }],
    });
    expect((await call(user, "GET", id)).status).toBe(404);
  }
  expect(await service.memberHome(admin, id)).toMatchObject({ status: "cancelled" });
});
