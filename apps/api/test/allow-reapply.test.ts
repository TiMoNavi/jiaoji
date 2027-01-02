import { randomUUID } from "node:crypto";
import { createContactApi } from "@jiaoji/contact/public";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { users } from "@jiaoji/identity/db";
import { createNotifyService } from "@jiaoji/notify/service";
import { createOnboarding } from "@jiaoji/onboarding/public";
import { createRosterModule } from "@jiaoji/roster";
import { createRosterService } from "@jiaoji/roster/service";
import { NotificationOpen, NotificationPage } from "@jiaoji/schema";
import { createApp } from "@jiaoji/server";
import { memoryRateLimiter } from "@jiaoji/service-kit";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createNotifications } from "../src/notifications";
import { createEventApi, createEventModule, createSignupApi } from "./support/local/events";
import { createIdentityApi } from "./support/local/identity";
import { localDelivery } from "./support/local/notification-delivery";

const host = randomUUID();
const guest = randomUUID();
const helper = randomUUID();
const origin = "https://reapply.test";
const authenticate = async (request: Request) => request.headers.get("X-Test-User");
const clock = () => new Date("2031-10-01T11:00:00Z");
let database: Awaited<ReturnType<typeof createTestDb>>;
let scene: ReturnType<typeof arrange>;

function arrange(db: Db) {
  const module = createEventModule(db, authenticate, origin, { clock });
  const events = createEventApi(db, module.service);
  const signups = createSignupApi(db, clock);
  const identity = createIdentityApi(db, authenticate, randomUUID());
  const drafts = createOnboarding(db);
  const roster = createRosterService(db, {
    events,
    signups,
    identity,
    clock,
    attempts: memoryRateLimiter({ limit: 20, windowMs: 60_000 }),
    onboarding: {
      onboarding: ({ user_id }) => drafts.get(user_id),
      saveOnboarding: ({ user_id, data }) => drafts.save(user_id, data, clock()),
    },
  });
  const local = createRosterModule(roster, authenticate, origin);
  const sources = { events, signups, identity, clock };
  const notify = createNotifyService(db, sources);
  const contacts = createContactApi(db, randomUUID(), sources);
  const notices = createNotifications(authenticate, origin, {
    notifications: notify.internal,
    contacts,
  });
  const app = createApp([module.register, local.register, notices.register]).app;
  const deliver = localDelivery(
    db,
    sources,
    notify.flush,
    notify.internal,
    contacts.notificationTarget,
  );
  return { service: module.service, signups, roster, app, deliver };
}

beforeAll(async () => {
  database = await createTestDb();
  const db = database.db as unknown as Db;
  await db.insert(users).values(
    [host, guest, helper].map((id, index) => ({
      id,
      displayName: ["主办人", "虚构嘉宾", "现场助手"][index]!,
      handle: "forum" + index,
    })),
  );
  scene = arrange(db);
}, 60_000);
afterAll(async () => database?.pg.close());

type Forum = { id: string; code: string };
async function openForum(policy: "approval" | "roster") {
  const draft = await scene.service.create(host, {
    title: "旧物再造论坛",
    description: "分享工具与工法",
    location: "圆桌交流厅",
    starts_at: "2031-10-02T09:00:00Z",
    ends_at: "2031-10-02T16:00:00Z",
    join_policy: policy,
  });
  let credential: string | undefined;
  if (policy === "roster") {
    await scene.roster.import(host, draft.id, {
      filename: "示例.csv",
      content: Buffer.from("姓名,学号,角色\n虚构嘉宾,S1001,嘉宾").toString("base64"),
      mapping: { 姓名: "name", 学号: "student_id", 角色: "duty" },
      methods: ["student_code"],
      admits: true,
      informed: true,
    });
    const { items } = await scene.roster.credentials(host, draft.id, "code");
    credential = items[0]?.secret;
  }
  const { id, code } = await scene.service.publish(host, draft.id);
  if (!code) throw new Error("缺少邀请");
  return { id, code, credential };
}

function request(actor: string, path: string, method: string, body?: unknown, code?: string) {
  return scene.app.request(origin + "/api" + path, {
    method,
    headers: {
      Origin: origin,
      "Content-Type": "application/json",
      "X-Test-User": actor,
      ...(code ? { "X-Invite-Code": code } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const manage = (forum: Forum, action: string, actor = host) =>
  request(actor, "/events/" + forum.id + "/members/" + guest, "PATCH", { action });
const standing = async ({ id }: Forum) =>
  (await scene.signups.standing({ event_id: id, user_id: guest, verify_event: true })).standing;
const myForm = ({ id }: Forum) => "/events/" + id + "/roster/form/mine";
const formBody = () => ({
  version: 1,
  submission_id: randomUUID(),
  answers: [{ question_id: "topic", value: "手工修复" }],
});

async function requireTopic({ id }: Forum) {
  const form = {
    version: 0,
    enabled: true,
    questions: [{ id: "topic", kind: "short_text", label: "想参加哪个主题", required: true }],
  };
  expect((await request(host, "/events/" + id + "/roster/form", "PUT", form)).status).toBe(200);
}

async function blockReturn(forum: Forum) {
  const original = (await standing(forum))?.event?.admission_id;
  expect(original).toBeTruthy();
  expect((await manage(forum, "remove")).status).toBe(204);
  await requireTopic(forum);
  const blocked = await manage(forum, "approve");
  expect(blocked.status).toBe(409);
  expect(await blocked.json()).toMatchObject({
    error: { details: { registration_required: true } },
  });
  expect((await request(guest, myForm(forum), "GET", undefined, forum.code)).status).toBe(403);
  expect(
    (await request(guest, myForm(forum) + "/submit", "POST", formBody(), forum.code)).status,
  ).toBe(403);
  return original;
}

async function allow(forum: Forum) {
  expect((await manage(forum, "allow_reapply")).status).toBe(204);
  const { viewer } = await scene.service.publicByCode(forum.code, guest);
  expect(viewer).toMatchObject({ state: "left", duties: [], event_id: null });
  expect(await standing(forum)).toBeNull();
  expect((await manage(forum, "approve")).status).toBe(404);
  const mine = await request(guest, myForm(forum), "GET", undefined, forum.code);
  expect(await mine.json()).toMatchObject({ enabled: true, complete: false });
}

async function submit(forum: Forum) {
  const path = myForm(forum) + "/submit";
  const submitted = await request(guest, path, "POST", formBody(), forum.code);
  expect(submitted.status).toBe(200);
}

async function checkNewAdmission(forum: Forum, original: string | undefined) {
  const current = await standing(forum);
  expect(current?.event?.admission_id).toBeTruthy();
  expect(current?.event?.admission_id).not.toBe(original);
  expect(current?.onsite).toBe(false);
  const { viewer } = await scene.service.publicByCode(forum.code, guest);
  expect(viewer).toMatchObject({ state: "active", duties: [], event_id: forum.id });
}

async function checkUpdates(forum: Forum) {
  // 真实投递器一次只处理一项。等审批和其他活动通知出队后，再复查一次没有重复发送。
  for (let turn = 0; turn < 10; turn++) {
    if (!(await scene.deliver())) break;
  }
  expect(await scene.deliver()).toBe(0);
  const path = "/events/" + forum.id + "/notifications";
  const page = async (user: string) =>
    NotificationPage.parse(await (await request(user, path, "GET")).json());
  const inbox = await page(guest);
  const notices = inbox.items.filter((item) => item.kind === "approval");
  expect(notices).toHaveLength(3);
  const others = await page(helper);
  expect(others.items.some((item) => item.kind === "approval")).toBe(false);
  const updates = await Promise.all(
    notices.map(async (item) => {
      const response = await request(guest, path + "/" + item.id + "/open", "GET");
      return NotificationOpen.parse(await response.json());
    }),
  );
  expect(updates).toContainEqual(
    expect.objectContaining({
      status: "available",
      target: { kind: "approval", event_id: forum.id, target_id: forum.id, version: 3 },
    }),
  );
}

it("论坛解除移出后本人方能答题，重新申请仍须审批，进度送达一次且不能借通知入场", async () => {
  const forum = await openForum("approval");
  const join = () => scene.service.join(guest, forum.code);
  await join();
  await scene.service.setMember(host, forum.id, guest, "approve");
  await scene.service.setDuties(host, forum.id, guest, ["staff"]);
  await scene.service.admit(helper, forum.id, ["staff"]);
  const original = await blockReturn(forum);
  expect((await manage(forum, "allow_reapply", helper)).status).toBe(404);
  expect((await manage(forum, "allow_reapply", guest)).status).toBe(404);
  await allow(forum);
  await checkUpdates(forum);
  expect(await standing(forum)).toBeNull();
  await expect(join()).rejects.toMatchObject({ code: "conflict" });
  await submit(forum);
  await expect(join()).resolves.toEqual({ state: "pending" });
  expect(await standing(forum)).toBeNull();
  expect((await manage(forum, "allow_reapply")).status).toBe(409);
  expect((await manage(forum, "approve")).status).toBe(204);
  await checkNewAdmission(forum, original);
});

it("仅名单场次解除移出后仍需同一名单核验和补答，不能转普通报名或恢复嘉宾职责", async () => {
  const forum = await openForum("roster");
  const { credential } = forum;
  if (!credential) throw new Error("缺少名单核验码");
  const claim = (secret: string) =>
    scene.roster.claim(guest, {
      invite_code: forum.code,
      method: "student_code",
      student_id: "S1001",
      secret,
    });
  const valid = () => claim(credential);
  expect((await valid()).admitted).toBe(true);
  const member = await scene.signups.membership({ event_id: forum.id, user_id: guest });
  expect(member.member?.duties).toEqual(["guest"]);
  const original = await blockReturn(forum);
  await expect(valid()).rejects.toMatchObject({ code: "forbidden" });
  await allow(forum);
  await expect(scene.service.join(guest, forum.code)).rejects.toMatchObject({ code: "forbidden" });
  await expect(valid()).rejects.toMatchObject({ code: "conflict" });
  await submit(forum);
  expect((await claim("wrong")).state).toBe("not_found");
  expect(await standing(forum)).toBeNull();
  expect((await valid()).admitted).toBe(true);
  await checkNewAdmission(forum, original);
});
