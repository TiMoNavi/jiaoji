import { randomUUID } from "node:crypto";
import { createContactApi } from "@jiaoji/contact/public";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { events } from "@jiaoji/event/db";
import { createIdentityApi } from "@jiaoji/identity/account/public";
import { users } from "@jiaoji/identity/db";
import { eventMembers } from "@jiaoji/signup/db";
import { ContactCodeSettings, EMPTY_EVENT_INFO, ProfileContactSection, Uuid } from "@jiaoji/schema";
import { createApp } from "@jiaoji/server";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createContactModule } from "./support/local/contacts";
import { createEventApi, localSignups } from "./support/local/events";
import { createMeModule } from "./support/local/me";
import { publishProfile, withdrawProfile } from "./support/local/publication";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(() => memory?.pg.close());

const origin = "https://contact.test";
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const code = "/me/contact-qrs/wechat";
const text = {
  label: "纸桥活动",
  kind: "email",
  value: "paper@example.test",
  audience: "connected",
};

function application() {
  const key = randomUUID();
  const authenticate = async (request: Request) => request.headers.get("X-Test-User");
  const directory = {
    identity: createIdentityApi(db),
    signups: localSignups(db),
    events: createEventApi(db),
  };
  const contacts = createContactApi(db, key, directory);
  const me = createMeModule(db, authenticate, origin, { contacts });
  const exchange = createContactModule(db, authenticate, origin, key);
  const { app } = createApp([me.register, exchange]);
  const call = (user: string | null, path: string, method = "GET", data?: object) =>
    app.request(origin + "/api" + path, {
      method,
      headers: {
        Origin: origin,
        "Content-Type": data === jpeg ? "image/jpeg" : "application/json",
        ...(user ? { "X-Test-User": user } : {}),
      },
      body: data === jpeg ? jpeg : JSON.stringify(data),
    });
  return { call, contacts };
}

async function participants(publicPage: boolean) {
  const owner = randomUUID();
  const viewer = randomUUID();
  const stranger = randomUUID();
  const handle = "host-" + owner.slice(0, 12);
  const event = randomUUID();
  await db.insert(users).values([
    { id: owner, handle, displayName: "乔木" },
    { id: viewer, displayName: "周禾" },
    { id: stranger, displayName: "新来的" },
  ]);
  await db
    .insert(events)
    .values({ id: event, createdBy: owner, status: "published", info: EMPTY_EVENT_INFO });
  await db.insert(eventMembers).values(
    [owner, viewer].map((userId) => ({
      eventId: event,
      userId,
      state: "active",
      joinedAt: new Date(),
    })),
  );
  await publishProfile(db, owner, publicPage);
  await publishProfile(db, viewer, false);
  return { owner, viewer, stranger, handle, event };
}

async function room(publicPage = true) {
  const { call, contacts } = application();
  const { owner, viewer, stranger, handle, event } = await participants(publicPage);
  const summary = "/profiles/" + handle;
  const profile = summary + "/contacts";
  const byId = "/profiles/by-id/" + owner + "/contacts";
  const activity = byId + "?event_id=" + event;
  const read = async (user: string | null, path = profile) => {
    const response = await call(user, path);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    return ProfileContactSection.parse(await response.json());
  };
  const settings = async () =>
    ContactCodeSettings.parse(await (await call(owner, "/me/contact-qrs/settings")).json());
  return {
    call,
    contacts,
    owner,
    viewer,
    stranger,
    event,
    profile,
    summary,
    byId,
    activity,
    read,
    settings,
  };
}

type Room = Awaited<ReturnType<typeof room>>;

async function send({ call, owner, viewer, event }: Room) {
  const result = await call(viewer, "/contacts/requests", "POST", {
    event_id: event,
    target_id: owner,
    message: "想了解你是怎么搭纸桥的。",
  });
  expect(result.status).toBe(201);
  return Uuid.parse(((await result.json()) as { id?: unknown }).id);
}

async function accept(group: Room, pending?: string) {
  const grant = pending ?? (await send(group));
  const result = await group.call(group.owner, "/contacts/requests/" + grant, "PATCH", {
    decision: "accepted",
  });
  expect(result.status).toBe(200);
  return grant;
}

function ticket(panel: ProfileContactSection) {
  const image = panel.items.find((row) => row.kind === "wechat");
  if (!image || !("ticket" in image)) throw new Error("未读取到二维码凭据");
  return image.ticket;
}

async function loaded(group: Room) {
  const { viewer, owner, call, read, profile, byId, activity, event } = group;
  const credential = ticket(await read(viewer));
  const imagePath = profile + "/images/wechat?ticket=" + credential;
  const secondPath =
    byId + "/images/wechat?event_id=" + event + "&ticket=" + ticket(await read(viewer, activity));
  for (const path of [imagePath, secondPath]) {
    const response = await call(viewer, path);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("Content-Type")).toBe("image/jpeg");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(jpeg);
    expect((await call(owner, path)).ok).toBe(false);
    expect((await call(null, path)).ok).toBe(false);
  }
  return { credential, imagePath, secondPath };
}

async function verifyBeforeAcceptance(group: Room) {
  const { viewer, owner, stranger, call, read, summary, profile, activity, event } = group;
  expect((await call(owner, code + "?audience=connected", "PUT", jpeg)).ok).toBe(true);
  expect((await call(owner, "/me/contacts", "POST", text)).status).toBe(201);
  const locked = [{ kind: "wechat" }, { kind: "email" }];
  expect(await read(null)).toEqual({ pub_no: 1, state: "guest", items: locked });
  expect(await read(stranger)).toEqual({
    pub_no: 1,
    state: "different",
    viewer_id: stranger,
    items: locked,
  });
  for (const path of [profile, activity])
    expect(await read(viewer, path)).toEqual({
      state: "available",
      viewer_id: viewer,
      peer_id: owner,
      event_id: event,
      pub_no: 1,
      items: locked,
    });
  expect(await (await call(viewer, summary)).json()).toMatchObject({ contacts: [] });
  const id = await send(group);
  expect(await read(viewer)).toMatchObject({ state: "outgoing", grant_id: id, items: locked });
  const reverse = "/profiles/by-id/" + viewer + "/contacts?event_id=" + event;
  expect(await read(owner, reverse)).toMatchObject({ state: "incoming", grant_id: id, items: [] });
  const fake = profile + "/images/wechat?ticket=" + "a".repeat(40);
  expect((await call(viewer, fake)).status).toBe(404);
  return id;
}

it("主页与活动入口同意前只返回种类，同意后在原入口各自取图，解除后旧地址与旧摘要同时收紧", async () => {
  const group = await room();
  const { viewer, owner, call, read, summary, byId, event } = group;
  const id = await verifyBeforeAcceptance(group);
  await accept(group, id);
  expect(await (await call(viewer, summary)).json()).toMatchObject({
    contacts: [{ value: text.value }],
  });
  const { imagePath, secondPath, credential } = await loaded(group);
  const switched = byId + "/images/wechat?event_id=" + event + "&ticket=" + credential;
  expect((await call(viewer, switched)).status).toBe(404);
  expect((await call(owner, "/contacts/friends/" + id, "DELETE")).status).toBe(204);
  for (const path of [imagePath, secondPath]) {
    const denied = await call(viewer, path);
    expect(denied.status).toBe(404);
    expect(denied.headers.get("cache-control")).toContain("no-store");
  }
  expect((await read(viewer)).items).toEqual([{ kind: "wechat" }, { kind: "email" }]);
  expect(await (await call(viewer, summary)).json()).toMatchObject({ contacts: [] });
});

it("旧上传仍仅本人保存，主动授权核对账号和图片版本，收紧后旧地址失效", async () => {
  const group = await room();
  const { owner, viewer, call, settings, read } = group;
  await accept(group);
  await call(owner, code, "PUT", jpeg);
  expect((await read(viewer)).items).toEqual([]);
  for (const invalid of ["public", "owner&audience=connected", ""]) {
    expect((await call(owner, code + "?audience=" + invalid, "PUT", jpeg)).status).toBe(422);
  }
  const old = (await settings()).items[0]!;
  expect(old).toMatchObject({ audience: "owner", legacy: true });
  const change = { expected_user_id: owner, audience: "connected", revision: old.revision };
  expect((await call(viewer, code, "PATCH", change)).status).toBe(403);
  expect((await call(owner, code, "PATCH", change)).status).toBe(200);
  expect((await call(owner, code, "PATCH", change)).status).toBe(409);
  const { imagePath } = await loaded(group);
  const revision = (await settings()).items[0]!.revision;
  const hide = await call(owner, code, "PATCH", { ...change, audience: "owner", revision });
  expect(await hide.json()).toMatchObject({ items: [{ legacy: false, audience: "owner" }] });
  expect((await call(viewer, imagePath)).status).toBe(404);
  expect((await read(viewer)).items).toEqual([]);
});

it("按编号必须确实在指定活动中，已公开主页也不能绕过。本人没有填写主页地址仍能按编号读取", async () => {
  const group = await room();
  const { stranger, owner, viewer, read, profile, activity, call, event, byId } = group;
  expect((await call(viewer, byId)).ok).toBe(false);
  expect((await call(viewer, byId + "?event_id=" + randomUUID())).ok).toBe(false);
  expect((await call(viewer, activity + "&event_id=" + event)).ok).toBe(false);
  expect((await call(stranger, activity)).ok).toBe(false);
  expect((await call(stranger, profile + "?event_id=" + event)).ok).toBe(false);
  expect((await call(null, activity)).ok).toBe(false);
  await call(owner, code + "?audience=event", "PUT", jpeg);
  const { secondPath } = await loaded(group);
  expect((await read(stranger)).items).toEqual([{ kind: "wechat" }]);
  await db
    .update(eventMembers)
    .set({ state: "left" })
    .where(and(eq(eventMembers.eventId, event), eq(eventMembers.userId, viewer)));
  expect((await call(viewer, activity)).ok).toBe(false);
  expect((await call(viewer, secondPath)).ok).toBe(false);
  expect(await read(viewer)).toMatchObject({ state: "different", items: [{ kind: "wechat" }] });
});

it.each(["contactSection", "contactImage"] as const)(
  "读取 %s 时撤回发布，不把已读到的文字和图发回浏览器",
  async (operation) => {
    const group = await room(false);
    const { call, owner, viewer, contacts, read, profile } = group;
    await call(owner, code + "?audience=connected", "PUT", jpeg);
    await call(owner, "/me/contacts", "POST", text);
    await accept(group);
    const path =
      operation === "contactSection"
        ? profile
        : profile + "/images/wechat?ticket=" + ticket(await read(viewer));
    if (operation === "contactSection") {
      const section = contacts.contactSection;
      contacts.contactSection = async (input) => {
        const found = await section(input);
        await withdrawProfile(db, owner);
        return found;
      };
    } else {
      const image = contacts.contactImage;
      contacts.contactImage = async (input) => {
        const found = await image(input);
        await withdrawProfile(db, owner);
        return found;
      };
    }
    const result = await call(viewer, path);
    expect(result.status).toBe(404);
    expect(await result.text()).not.toMatch(/paper@example|base64|ticket/);
    expect((await call(viewer, profile)).status).toBe(404);
  },
);

it.each(["summary", "profile", "image"] as const)(
  "已读到资料但尚未交付 %s 时解除，原文和图片立即失效",
  async (mode) => {
    const group = await room();
    const { owner, viewer, contacts, call, read, profile, summary } = group;
    await call(owner, code + "?audience=connected", "PUT", jpeg);
    await call(owner, "/me/contacts", "POST", text);
    const id = await accept(group);
    const image = profile + "/images/wechat?ticket=" + ticket(await read(viewer));
    const confirm = contacts.confirmRead;
    let removed = false;
    contacts.confirmRead = async (input) => {
      removed = (await call(viewer, "/contacts/friends/" + id, "DELETE")).status === 204;
      return confirm(input);
    };
    const response = await call(viewer, { summary, profile, image }[mode]);
    expect(removed).toBe(true);
    if (mode === "summary") expect(await response.json()).toMatchObject({ contacts: [] });
    else expect(response.status).toBe(404);
  },
);

it("另有共同活动也不能掩盖取图途中退出指定活动", async () => {
  const group = await room();
  const { owner, viewer, contacts, call, event } = group;
  await call(owner, code + "?audience=event", "PUT", jpeg);
  const other = randomUUID();
  await db
    .insert(events)
    .values({ id: other, createdBy: owner, status: "published", info: EMPTY_EVENT_INFO });
  await db.insert(eventMembers).values(
    [owner, viewer].map((userId) => ({
      eventId: other,
      userId,
      state: "active",
      joinedAt: new Date(),
    })),
  );
  const { secondPath } = await loaded(group);
  const image = contacts.contactImage;
  contacts.contactImage = async (input) => {
    const found = await image(input);
    await db
      .update(eventMembers)
      .set({ state: "left" })
      .where(and(eq(eventMembers.eventId, event), eq(eventMembers.userId, viewer)));
    return found;
  };
  expect((await call(viewer, secondPath)).status).toBe(404);
});

it("旧服务缺少复核版本，不把文字或图片交给读者", async () => {
  const group = await room();
  const { owner, viewer, contacts, call, profile, summary } = group;
  await call(owner, code + "?audience=connected", "PUT", jpeg);
  await call(owner, "/me/contacts", "POST", text);
  await accept(group);
  const { imagePath } = await loaded(group);
  const { contactSection, visibleTo, contactImage } = contacts;
  contacts.contactSection = async (input) => ({
    ...(await contactSection(input)),
    revision: undefined,
  });
  contacts.visibleTo = async (input) => ({ ...(await visibleTo(input)), revision: undefined });
  contacts.contactImage = async (input) => ({
    ...(await contactImage(input)),
    revision: undefined,
  });
  expect((await call(viewer, profile)).status).toBe(404);
  expect((await call(viewer, imagePath)).status).toBe(404);
  expect(await (await call(viewer, summary)).json()).toMatchObject({ contacts: [] });
});

it("同场成员仍可打开活动结束后的非公开主页，独立好友可见项保留，同场可见项不再开放", async () => {
  const group = await room(false);
  const { owner, viewer, call, event, read, activity } = group;
  await call(owner, code + "?audience=event", "PUT", jpeg);
  await call(owner, "/me/contacts", "POST", text);
  await accept(group);
  await db
    .update(events)
    .set({ info: { ...EMPTY_EVENT_INFO, ends_at: new Date(0).toISOString() } })
    .where(eq(events.id, event));
  expect(await read(viewer)).toMatchObject({
    state: "friend",
    items: [{ kind: "wechat" }, { kind: "email", value: text.value }],
  });
  expect((await call(viewer, activity)).status).toBe(404);
});
