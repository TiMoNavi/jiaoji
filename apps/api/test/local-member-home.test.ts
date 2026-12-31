import { randomUUID } from "node:crypto";
import { createAssistantService } from "@jiaoji/assistant";
import { createContactApi } from "@jiaoji/contact/public";
import { outbox, type Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { users } from "@jiaoji/identity/db";
import {
  MemberHome,
  NotificationPage,
  OwnedEvent,
  PublicEvent,
  outboxMessage,
  toMcpToolName,
  type ActivityList,
} from "@jiaoji/schema";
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

async function deliverAll(home: ReturnType<typeof createLocalMemberHome>) {
  for (let pass = 0; pass < 12; pass++) {
    if (!(await home.deliver())) return;
  }
  throw Error("通知未投递完");
}

function localApp(withActivityTools: boolean) {
  const authenticate = async (request: Request) => request.headers.get("X-Test-User");
  const events = createEventModule(db, authenticate, origin);
  const signups = localSignups(db);
  const activities = createActivityApi(db, signups);
  const profiles = createProfileApi(db);
  const identity = createIdentityApi(db);
  const readers = { events: createEventApi(db, events.service), signups, identity };
  const contacts = createContactApi(db, randomUUID(), readers);
  const boards = createActivityModule(db, authenticate, origin, { signups });
  const assistants = createAssistantService(db, {
    signups,
    profiles,
    activities,
    tools: withActivityTools ? boards.tools : [],
  });
  const home = createLocalMemberHome(db, authenticate, origin, {
    ...readers,
    activities,
    profiles,
    contacts,
    assistants: assistants.api,
  });
  const { app } = createApp([boards.register, home.register, events.register]);
  return {
    app,
    deliver: () => deliverAll(home),
    service: events.service,
    readers,
    activities,
    profiles,
    boards: boards.service,
    assistant: assistants.api,
  };
}

async function setup(withActivityTools = false) {
  const local = localApp(withActivityTools);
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
  const call = (user: string | null, path: string, method = "GET", data?: unknown) =>
    local.app.request(base + path, {
      method,
      headers: {
        Origin: origin,
        ...(user ? { "X-Test-User": user } : {}),
        ...(data ? { "Content-Type": "application/json" } : {}),
      },
      body: JSON.stringify(data),
    });
  const home = async () => MemberHome.parse(await (await call(member, "/home?track=甲厅")).json());
  const list = async (actor: string = member) =>
    NotificationPage.parse(await (await call(actor, "/notifications")).json());
  const approve = () => local.service.setMember(owner, event.id, member, "approve");
  await local.service.join(member, event.code!);
  return { ...local, call, home, list, approve, event };
}

async function participant() {
  const { call, approve, event, boards, assistant, home } = await setup(true);
  await approve();
  const items = async (actor = member) => {
    const response = await call(actor, "/activities");
    expect(response.status).toBe(200);
    return ((await response.json()) as ActivityList).items;
  };
  const act = (id: string, action: string, input: unknown) =>
    call(member, "/activities/" + id + "/actions", "POST", {
      action,
      input,
      request_id: randomUUID(),
    });
  const ask = async (name: string, input = {}) => {
    const { assistant: binding } = await assistant.resolve({
      preset: "people",
      purpose: "activity",
      user_id: member,
      event_id: event.id,
    });
    return assistant.call({
      ...binding,
      owner: { userId: member, conversationId: randomUUID(), turn: 1, eventId: event.id },
      namespace: "activity",
      name: toMcpToolName(name),
      input,
    });
  };
  return { items, ask, act, event, boards, home };
}

it("空日程只在后台出现，补一个环节后成员能看到、收藏并请助手核对", async () => {
  const { event, items, ask, boards, home, act } = await participant();
  const schedule = await boards.create(owner, event.id, {
    kind: "schedule",
    title: "纸扇讲解日程",
  });
  const slot = async () => (await home()).slots.find((item) => item.instance_id === schedule.id);
  const item = {
    id: randomUUID(),
    title: "折扇题字",
    starts_at: event.info.starts_at!,
    ends_at: null,
    track: "甲厅",
    location: "东馆",
    speaker: "",
    description: "",
  };
  const favorite = () => act(schedule.id, "favorite", { item_id: item.id, on: true });
  expect(await items(owner)).toMatchObject([{ id: schedule.id }]);
  expect(await items()).toEqual([]);
  expect(await slot()).toBeUndefined();
  expect(JSON.stringify(await home())).not.toContain(schedule.title);
  expect(await ask("activity.schedule")).toMatchObject({
    denied: expect.any(String),
    output: null,
  });
  expect((await favorite()).status).toBe(409);
  await boards.update(owner, event.id, schedule.id, {
    version: schedule.version,
    config: { items: [item] },
  });
  expect(await items()).toMatchObject([{ id: schedule.id, data: { favorites: [] } }]);
  expect(await slot()).toMatchObject({ activity: { activity_id: schedule.id } });
  expect((await favorite()).status).toBe(200);
  expect(await ask("activity.schedule", { when: "favorites" })).toMatchObject({
    denied: null,
    output: { value: { items: [{ title: item.title, favorite: true }] } },
  });
});

async function projectContest({ boards, event }: Awaited<ReturnType<typeof participant>>) {
  const board = await boards.create(owner, event.id, { kind: "board" });
  const submitted = await boards.act(owner, event.id, board.id, {
    action: "submit",
    request_id: randomUUID(),
    input: { title: "纸扇绘画", summary: "", url: "" },
  });
  if (submitted.kind !== "board") throw new Error("项目提交结果无效");
  const entry_id = submitted.data.entries[0]!.id;
  const contest = await boards.create(owner, event.id, {
    kind: "contest",
    title: "扇面评选",
    config: {
      scoring: "audience",
      judges: [],
      audience_votes: 1,
      tracks: [],
      closes_at: null,
      criteria: [{ id: randomUUID(), name: "画面", max: 10 }],
    },
  });
  return { board, entry_id, contest };
}

it("没有接入项目的评选不露出也不接收投票，接入已有作品后成员和助手都能用", async () => {
  const scene = await participant();
  const { event, items, ask, boards, home, act } = scene;
  const { board, entry_id, contest } = await projectContest(scene);
  const vote = () => act(contest.id, "vote", { entry_id, on: true });
  expect((await items(owner)).map((row) => row.id)).toContain(contest.id);
  expect(await items()).toMatchObject([{ id: board.id }]);
  expect(JSON.stringify(await home())).not.toContain(contest.id);
  expect(await ask("activity.contest")).toMatchObject({ denied: expect.any(String), output: null });
  expect((await vote()).status).toBe(409);
  await boards.update(owner, event.id, contest.id, {
    version: contest.version,
    links: { entries: board.id },
  });
  expect((await items()).find((row) => row.id === contest.id)).toMatchObject({
    data: { my_votes: [] },
  });
  expect((await home()).slots.map((slot) => slot.instance_id)).toContain(contest.id);
  expect((await vote()).status).toBe(200);
  expect(await ask("activity.contest")).toMatchObject({
    denied: null,
    output: { value: { contests: [{ name: contest.title, entry_count: 1, open: true }] } },
  });
});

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

it("已入场的管理员发新公告时默认只在站内可见，重试也只通知其他报名者一次", async () => {
  const { app, call, approve, deliver, event, list, service } = await setup();
  await approve();
  await service.setDuties(owner, event.id, member, ["admin"]);
  await service.join(visitor, event.code!);
  await service.setMember(owner, event.id, visitor, "approve");
  const announcement = "领材料请到折扇馆北门";
  const send = () => call(member, "", "PATCH", { announcement, announcement_revision: 0 });
  for (const response of [await send(), await send()]) {
    expect(response.status).toBe(200);
    expect(OwnedEvent.parse(await response.json())).toMatchObject({
      announcement,
      announcement_public: false,
      announcement_revision: 1,
      announcement_recipient_count: 1,
    });
  }
  const invited = await app.request(`${origin}/api/invites/${event.code}`);
  expect(invited.status).toBe(200);
  const raw = await invited.json();
  expect(PublicEvent.parse(raw).announcement).toBe("");
  expect(JSON.stringify(raw)).not.toContain(announcement);
  await deliver();
  await deliver();
  const announcements = async (id: string) =>
    (await list(id)).items.filter((item) => item.kind === "announcement");
  expect(await announcements(member)).toHaveLength(0);
  expect(await announcements(owner)).toHaveLength(0);
  expect(await announcements(visitor)).toHaveLength(1);
  const home = await call(visitor, "/home");
  expect(MemberHome.parse(await home.json()).announcement).toBe(announcement);
});

it("公告投递一次，列表、主页、已读进度一致，改版和移出后不再打开旧目标", async () => {
  const { call, approve, deliver, home, event, list, service } = await setup();
  await approve();
  await service.update(owner, event.id, { announcement: "请到展台集合" });
  await deliver();
  await deliver();
  const { items, unread_count } = await list();
  expect(unread_count).toBe(2);
  expect(items.filter((item) => item.kind === "announcement")).toHaveLength(1);
  expect((await list(owner)).items).toEqual([]);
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
  expect((await list(owner)).unread_count).toBe(0);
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
