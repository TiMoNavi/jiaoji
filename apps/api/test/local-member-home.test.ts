import { randomUUID } from "node:crypto";
import { createAssistantService } from "@jiaoji/assistant";
import { createContactApi } from "@jiaoji/contact/public";
import { outbox, type Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { users } from "@jiaoji/identity/db";
import { MemberHome, NotificationPage, outboxMessage } from "@jiaoji/schema";
import { createApp } from "@jiaoji/server";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { createActivityApi, createActivityModule } from "./support/local/activity";
import { createEventApi, createEventModule, localSignups } from "./support/local/events";
import { createIdentityApi } from "./support/local/identity";
import { createLocalMemberHome } from "./support/local/member-home";
import { createProfileApi } from "./support/local/profile";

const origin = "https://jiaoji.test";
const owner = randomUUID();
const member = randomUUID();
const visitor = randomUUID();
let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;

beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
  await db.insert(users).values([
    { id: owner, displayName: "折扇主办" },
    { id: member, displayName: "折扇参加者" },
    { id: visitor, displayName: "折扇访客" },
  ]);
}, 60_000);

afterAll(async () => memory?.pg.close());

function localApp() {
  const authenticate = async (request: Request) => request.headers.get("X-Test-User");
  const events = createEventModule(db, authenticate, origin);
  const signups = localSignups(db);
  const activities = createActivityApi(db, signups);
  const profiles = createProfileApi(db);
  const identity = createIdentityApi(db);
  const readers = { events: createEventApi(db, events.service), signups, identity };
  const contacts = createContactApi(db, randomUUID(), readers);
  const assistants = createAssistantService(db, { signups, profiles, activities, tools: [] });
  const home = createLocalMemberHome(db, authenticate, origin, {
    ...readers,
    activities,
    profiles,
    contacts,
    assistants: assistants.api,
  });
  const { app } = createApp([
    createActivityModule(db, authenticate, origin).register,
    home.register,
    events.register,
  ]);
  async function deliver() {
    for (let pass = 0; pass < 12; pass++) {
      if (!(await home.deliver())) return;
    }
    throw Error("通知未投递完");
  }
  return { app, deliver, service: events.service, readers, activities, profiles };
}

async function setup() {
  const local = localApp();
  const draft = await local.service.create(owner, {
    title: "折扇创作夜",
    description: "虚构活动",
    location: "纸扇馆",
    kind: "hackathon",
    join_policy: "approval",
    starts_at: new Date(Date.now() + 86_400_000).toISOString(),
    ends_at: new Date(Date.now() + 90_000_000).toISOString(),
  });
  const event = await local.service.publish(owner, draft.id);
  const base = origin + "/api/events/" + event.id;
  const call = (user: string | null, path: string, method = "GET") =>
    local.app.request(base + path, {
      method,
      headers: { Origin: origin, ...(user ? { "X-Test-User": user } : {}) },
    });
  const home = async () => MemberHome.parse(await (await call(member, "/home?track=甲厅")).json());
  const list = async (actor = member) =>
    NotificationPage.parse(await (await call(actor, "/notifications")).json());
  const approve = () => local.service.setMember(owner, event.id, member, "approve");
  await local.service.join(member, event.code!);
  return { ...local, call, home, list, approve, event };
}

it("本机预览必须先登录并入场，默认空画像仍能看五段主页与本人审批通知", async () => {
  const { call, approve, deliver, home, event, list } = await setup();
  expect((await call(null, "/home")).status).toBe(401);
  expect((await call(null, "/notifications")).status).toBe(401);
  expect((await call(visitor, "/notifications")).status).toBe(403);
  expect((await call(member, "/home")).status).toBe(404);
  expect((await call(visitor, "/home")).status).toBe(404);
  await approve();
  await deliver();
  const page = await home();
  expect(page).toMatchObject({
    event_id: event.id,
    track: "甲厅",
    current_phase: "signup",
    poster: { title: "折扇创作夜" },
    profile: { state: "empty" },
    assistants: { people: false, activity: false },
    notifications: { items: [{ kind: "approval" }], unread_count: 1 },
    issues: [],
  });
  expect(page.phases).toHaveLength(5);
  expect((await list(owner)).items).toEqual([]);
  expect((await call(member, "/home")).headers.get("cache-control")).toContain("no-store");
});

it("公告投递一次，列表、主页、已读进度一致，改版和移出后不再打开旧目标", async () => {
  const { call, approve, deliver, home, event, list, service } = await setup();
  await approve();
  await service.update(owner, event.id, { announcement: "请到展台集合" });
  await deliver();
  await deliver();
  const { items, unread_count } = await list();
  expect(unread_count).toBe(2);
  expect((await home()).notifications).toEqual({ items, unread_count });
  const id = items.find((item) => item.kind === "announcement")!.id;
  const path = "/notifications/" + id;
  const open = async () => (await call(member, path + "/open")).json();
  expect(await open()).toMatchObject({ status: "available", target: { event_id: event.id } });
  expect((await call(visitor, path + "/open")).status).toBe(404);
  expect((await call(visitor, path + "/read", "POST")).status).toBe(404);
  expect((await call(member, path + "/read", "POST")).status).toBe(204);
  expect((await home()).notifications?.unread_count).toBe(1);
  expect((await call(member, "/notifications/read-all", "POST")).status).toBe(204);
  expect((await home()).notifications?.unread_count).toBe(0);
  expect((await list(owner)).unread_count).toBe(1);
  await service.update(owner, event.id, { announcement: "改到一楼" });
  expect(await open()).toMatchObject({ status: "expired" });
  await service.setMember(owner, event.id, member, "remove");
  expect((await call(member, "/home")).status).toBe(404);
  expect(await open()).toMatchObject({ status: "forbidden" });
});

it("切换时段后的主页、通知与目标版本一致，不修改共享事件的投递标记", async () => {
  const { call, approve, deliver, home, event, list, service } = await setup();
  await approve();
  const revision = (await home()).phase_version;
  await service.editPhases(owner, event.id, { revision, phase_id: "team" });
  await deliver();
  const next = await home();
  expect(next.current_phase).toBe("team");
  const item = (await list()).items.find((item) => item.kind === "phase")!;
  const opened = await call(member, "/notifications/" + item.id + "/open");
  expect(await opened.json()).toMatchObject({
    status: "available",
    target: { event_id: event.id, version: next.phase_version, kind: "phase" },
  });
  const rows = await db.select().from(outbox).where(eq(outbox.key, event.id));
  expect(rows.some((row) => row.topic === "event.phase.changed")).toBe(true);
  expect(rows.every((row) => row.deliveredAt === null)).toBe(true);
});

it("局部服务出错只收起对应板块和通知，恢复后重新读取；入场资格不明时拒绝整页", async () => {
  const { home, approve, readers, profiles, activities, call } = await setup();
  await approve();
  const failure = new Error("内部故障原因");
  vi.spyOn(readers.events, "gates").mockRejectedValueOnce(failure);
  vi.spyOn(profiles, "home").mockRejectedValueOnce(failure);
  vi.spyOn(activities, "home").mockRejectedValueOnce(failure);
  const partial = await home();
  expect(partial.notifications).toBeNull();
  expect(partial.issues).toEqual(
    expect.arrayContaining(["notifications", "profiles", "activities"]),
  );
  expect(partial.poster.title).toBe("折扇创作夜");
  expect(partial.profile.state).toBe("unavailable");
  expect((await home()).issues).toEqual([]);
  vi.spyOn(readers.signups, "membership").mockRejectedValueOnce(failure);
  const blocked = await call(member, "/home");
  expect(blocked.status).toBe(503);
  expect(await blocked.text()).not.toMatch(/内部故障原因|折扇创作夜/);
});

it("内存库单连接在消费事务外核实注销状态，不误清有效账号的通知", async () => {
  const { approve, deliver, list } = await setup();
  await approve();
  await deliver();
  const before = await list();
  expect(before.items.length).toBe(1);
  await db.insert(outbox).values(
    outboxMessage("account.deletion_requested", member, {
      user_id: member,
      requested_at: new Date().toISOString(),
    }),
  );
  await deliver();
  expect(await list()).toEqual(before);
});
