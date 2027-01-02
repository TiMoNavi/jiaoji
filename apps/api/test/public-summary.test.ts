import { createHash, randomUUID } from "node:crypto";
import { createContactApi } from "@jiaoji/contact/public";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { users } from "@jiaoji/identity/db";
import { events } from "@jiaoji/event/db";
import { eventMembers } from "@jiaoji/signup/db";
import { createIdentityApi } from "@jiaoji/identity/account/public";
import { EMPTY_EVENT_INFO, PROFILE_INTERNAL, PublicProfile } from "@jiaoji/schema";
import { createApp } from "@jiaoji/server";
import { internalClient, internalGuard, internalHandler } from "@jiaoji/service-kit";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createEventApi, localSignups } from "./support/local/events";
import { createMeModule } from "./support/local/me";
import { createProfileApi, createProfileModule } from "./support/local/profile";
import { publishProfile, withdrawProfile } from "./support/local/publication";

const origin = "https://profile.example";
const authenticate = async (request: Request) => request.headers.get("X-Test-User");
let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;

beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(async () => memory?.pg.close());

function setup(clock?: () => Date) {
  const signups = localSignups(db);
  const contacts = createContactApi(db, "synthetic-public-test-only".padEnd(32, "."), {
    identity: createIdentityApi(db),
    events: createEventApi(db),
    signups,
  });
  const eventId = randomUUID();
  async function join(owner: string, peer: string) {
    await db.insert(events).values({
      id: eventId,
      createdBy: owner,
      status: "published",
      info: EMPTY_EVENT_INFO,
    });
    await db.insert(eventMembers).values(
      [owner, peer].map((userId) => ({
        userId,
        eventId,
        state: "active",
        joinedAt: new Date(),
      })),
    );
  }
  async function change(peer: string, state: "active" | "left") {
    await db.update(eventMembers).set({ state }).where(eq(eventMembers.userId, peer));
  }
  const me = createMeModule(db, authenticate, origin, { contacts, signups });
  const profile = createProfileModule(db, authenticate, origin, { signups, clock });
  const { app } = createApp([me.register, profile.register]);
  const get = (path: string, viewer?: string) =>
    app.request("/api/" + path, {
      headers: viewer ? { "X-Test-User": viewer } : {},
    });
  const read = (handle: string, viewer?: string) =>
    Promise.all([get("profiles/" + handle, viewer), get("profiles/" + handle + "/page", viewer)]);
  return { contacts, join, change, service: profile.service, get, read };
}
type Room = ReturnType<typeof setup>;

async function person(handle: string, displayName: string) {
  const id = randomUUID();
  await db.insert(users).values({ id, handle, displayName });
  return id;
}

async function prepare(room: Room, id: string, displayName?: string) {
  const first = await room.service.readFirstStep(id);
  const saved = await room.service.saveFirstStep(id, {
    draft_version: first.draft_version,
    material_ids: [],
    interest: "记录野外的鸟鸣",
    ...(displayName ? { display_name: displayName } : {}),
  });
  await room.service.confirm(id, [saved.interest!.id]);
}

async function visible(room: Room, handle: string, displayName: string, viewer?: string) {
  const [summary, page] = await room.read(handle, viewer);
  for (const response of [summary, page]) {
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
  }
  const raw: unknown = await summary.json();
  const body = PublicProfile.parse(raw);
  expect(raw).toEqual(body);
  const view: unknown = await page.json();
  expect(view).toMatchObject({
    profile: { owner: { handle, displayName }, meta: { updatedAt: body.published_at } },
  });
  expect(body).toMatchObject({ handle, display_name: displayName });
  return { body, view };
}

async function hidden(room: Room, handle: string, viewer?: string) {
  for (const response of await room.read(handle, viewer)) {
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toMatchObject({
      error: { code: "not_found", message: "没有这个主页" },
    });
  }
}

it("摘要和正文共用本人确认的发布名，后台改名和未发布的改稿都不改变它", async () => {
  const room = setup();
  const handle = "frozen-name";
  const owner = await person(handle, "秋林");
  await prepare(room, owner);
  await room.service.publish(owner, true);
  await db.update(users).set({ displayName: "仅后台可见" }).where(eq(users.id, owner));
  const draft = await room.service.readFirstStep(owner);
  await room.service.saveFirstStep(owner, {
    draft_version: draft.draft_version,
    display_name: "新画册",
  });
  const old = await visible(room, handle, "秋林");
  expect(JSON.stringify(old)).not.toMatch(/仅后台可见|新画册/);
  expect(await (await room.get("me", owner)).json()).toMatchObject({ display_name: "仅后台可见" });
  await room.service.publish(owner, true);
  expect(JSON.stringify(await visible(room, handle, "新画册"))).not.toContain("仅后台可见");
});

it("两人公开名相同，仍按主页地址和实际归属读取姓名与联系方式", async () => {
  const room = setup();
  const people = ["bird-east", "bird-west"];
  for (const handle of people) {
    const id = await person(handle, "私下-" + handle);
    await prepare(room, id, "冬青");
    await room.service.publish(id, true);
    await room.contacts.add({
      user_id: id,
      input: { kind: "email", value: handle + "@example.org", label: "", audience: "public" },
    });
    await room.contacts.add({
      user_id: id,
      input: { kind: "email", value: "hidden@example.org", label: "", audience: "owner" },
    });
  }
  const viewer = await person("bird-friend", "同行");
  for (const handle of people) {
    expect((await visible(room, handle, "冬青")).body.contacts).toEqual([]);
    const { body, view } = await visible(room, handle, "冬青", viewer);
    expect(body.contacts).toEqual([{ kind: "email", label: "", value: handle + "@example.org" }]);
    expect(JSON.stringify(view)).not.toMatch(/私下|example\.org/);
  }
});

it("缺少发布快照、没有冻结姓名的旧版不能回退到后台昵称", async () => {
  const room = setup();
  const owner = await person("old-page", "备用昵称");
  await publishProfile(db, owner, true);
  expect(JSON.stringify(await visible(room, "old-page", "个人主页"))).not.toContain("备用昵称");
});

it("账号昵称带联系方式时，不能借默认名绕过单独的授权", async () => {
  const room = setup();
  const owner = await person("contact-name", "o@example.org");
  await prepare(room, owner);
  const release = await room.service.publish(owner, true);
  expect(JSON.stringify(release.public_profile)).not.toContain("o@example.org");
  expect(JSON.stringify(await visible(room, "contact-name", "个人主页"))).not.toContain(
    "o@example.org",
  );
});

it("场外关闭后只给同场成员已发布的名字和获准渠道，退出、撤回、注销后旧地址失效", async () => {
  const room = setup();
  const handle = "shared-park";
  const owner = await person(handle, "账号名");
  const peer = await person("peer-park", "同行");
  await room.join(owner, peer);
  await prepare(room, owner, "公开名");
  await room.contacts.add({
    user_id: owner,
    input: { kind: "email", value: "event@example.org", label: "", audience: "event" },
  });
  await room.service.publish(owner, true);
  expect((await visible(room, handle, "公开名")).body.contacts).toEqual([]);
  await room.service.publish(owner, false);
  await hidden(room, handle);
  await hidden(room, handle, randomUUID());
  const { body } = await visible(room, handle, "公开名", peer);
  expect(body.contacts).toEqual([{ kind: "email", label: "", value: "event@example.org" }]);
  await room.change(peer, "left");
  await hidden(room, handle, peer);
  await room.change(peer, "active");
  await withdrawProfile(db, owner);
  await hidden(room, handle, peer);
  await room.service.publish(owner, true);
  await db.update(users).set({ status: "deleting" }).where(eq(users.id, owner));
  await hidden(room, handle);
  await hidden(room, handle, peer);
});

it("读取联系渠道期间撤回发布，已经打开的请求也不能带出资料", async () => {
  const room = setup();
  const owner = await person("during-query", "隐名");
  await prepare(room, owner, "竹林");
  await room.service.publish(owner, true);
  const visibleTo = room.contacts.visibleTo;
  room.contacts.visibleTo = async (input) => {
    const found = await visibleTo(input);
    await withdrawProfile(db, owner);
    return found;
  };
  const response = await room.get("profiles/during-query");
  expect(response.status).toBe(404);
  expect(await response.text()).not.toMatch(/隐名|竹林/);
});

it("普通发布状态请求没有姓名，废弃的跨服务整页和事实读取已移除", async () => {
  const room = setup();
  const owner = await person("scope-test", "后台别名");
  await prepare(room, owner, "小鲸");
  await room.service.publish(owner, true);
  const profiles = createProfileApi(db);
  expect(await profiles.publishedAt({ user_id: owner })).not.toHaveProperty("display_name");
  for (const method of ["publishedFacts", "publishedPage"]) {
    expect(PROFILE_INTERNAL).not.toHaveProperty(method);
    expect(profiles).not.toHaveProperty(method);
  }
});

it("同名者在请求期间接手旧地址，也不能收到原主人的联系渠道", async () => {
  const room = setup();
  const owner = await person("name-change", "原主");
  const guest = await person("name-next", "新人");
  for (const id of [owner, guest]) {
    await prepare(room, id, "鹭岛");
    await room.service.publish(id, true);
  }
  await room.contacts.add({
    user_id: owner,
    input: { kind: "email", value: "former@example.org", label: "", audience: "public" },
  });
  const visibleTo = room.contacts.visibleTo;
  room.contacts.visibleTo = async (input) => {
    const found = await visibleTo(input);
    await db.update(users).set({ handle: "name-away" }).where(eq(users.id, owner));
    await db.update(users).set({ handle: "name-change" }).where(eq(users.id, guest));
    room.contacts.visibleTo = visibleTo;
    return found;
  };
  const response = await room.get("profiles/name-change");
  expect(response.status).toBe(404);
  expect(await response.text()).not.toContain("former@example.org");
  expect((await visible(room, "name-change", "鹭岛")).body.contacts).toEqual([]);
});

it("查阅同场渠道期间退场，丢弃已读渠道，重新访问只剩公开信息", async () => {
  const room = setup();
  const owner = await person("end-visit", "后台称呼");
  const peer = await person("end-guest", "同场人");
  await room.join(owner, peer);
  await prepare(room, owner, "芦苇");
  await room.service.publish(owner, true);
  await room.contacts.add({
    user_id: owner,
    input: { kind: "email", value: "birds@example.org", label: "", audience: "event" },
  });
  const visibleTo = room.contacts.visibleTo;
  room.contacts.visibleTo = async (input) => {
    const found = await visibleTo(input);
    await room.change(peer, "left");
    return found;
  };
  const response = await room.get("profiles/end-visit", peer);
  expect(response.status).toBe(404);
  expect(await response.text()).not.toContain("birds@example.org");
  expect((await visible(room, "end-visit", "芦苇", peer)).body.contacts).toEqual([]);
});

function gateway() {
  const proof = randomUUID();
  const callers = { api: createHash("sha256").update(proof).digest("hex") };
  const check = internalGuard("profile", "api", { token: "local", callers });
  const profile = internalHandler(PROFILE_INTERNAL, createProfileApi(db), check);
  return internalClient("profile", PROFILE_INTERNAL, {
    url: "https://profile.invalid",
    token: "api." + proof,
    fetch: async (input, init) => {
      const request = new Request(input, init);
      const method = new URL(request.url).pathname.split("/").at(-1)!;
      return profile(method, request);
    },
  });
}

it("网关经内部契约只取同一发布版的姓名和状态，未发布与撤回后为空", async () => {
  const room = setup();
  const owner = await person("summary-gateway", "未授权昵称");
  const client = gateway();
  const read = () => client.publishedSummary({ user_id: owner });
  await prepare(room, owner, "翠羽");
  expect(await read()).toBeNull();
  const saved = await room.service.publish(owner, true);
  expect(await read()).toEqual({
    at: new Date(saved.published_at),
    public_page: true,
    custom_avatar: false,
    pub_no: saved.pub_no,
    display_name: "翠羽",
  });
  await withdrawProfile(db, owner);
  expect(await read()).toBeNull();
});

it("单独收紧联系渠道可见范围后，旧链接不再返回该渠道，名字和发布版不变", async () => {
  const room = setup();
  const handle = "channel-policy";
  const owner = await person(handle, "账号用名");
  await prepare(room, owner, "苔原");
  await room.service.publish(owner, true);
  const channel = { kind: "email" as const, value: "moss@example.org", label: "来信" };
  const { id } = await room.contacts.add({
    user_id: owner,
    input: { ...channel, audience: "public" },
  });
  const viewer = await person("moss-reader", "访客");
  expect((await visible(room, handle, "苔原")).body.contacts).toEqual([]);
  const before = await visible(room, handle, "苔原", viewer);
  expect(before.body.contacts).toEqual([channel]);
  await room.contacts.update({ user_id: owner, id, input: { ...channel, audience: "owner" } });
  const after = await visible(room, handle, "苔原", viewer);
  expect(after.body.contacts).toEqual([]);
  expect(after.body.published_at).toBe(before.body.published_at);
  expect((await visible(room, handle, "苔原", owner)).body.contacts).toEqual([channel]);
});

it("查联系渠道期间同一毫秒重新发布，不能把前后两个版本拼在一起", async () => {
  const room = setup(() => new Date("2027-04-12T08:00:00.000Z"));
  const handle = "next-edition";
  const owner = await person(handle, "账号名字");
  await prepare(room, owner, "花园");
  const original = await room.service.publish(owner, true);
  const step = await room.service.readFirstStep(owner);
  await room.service.saveFirstStep(owner, {
    draft_version: step.draft_version,
    display_name: "小径",
  });
  const visibleTo = room.contacts.visibleTo;
  let republished: string | undefined;
  room.contacts.visibleTo = async (input) => {
    const found = await visibleTo(input);
    const next = await room.service.publish(owner, true);
    republished = next.published_at;
    room.contacts.visibleTo = visibleTo;
    return found;
  };
  const response = await room.get("profiles/" + handle);
  expect(republished).toBe(original.published_at);
  expect(response.status).toBe(404);
  expect(await response.text()).not.toMatch(/花园|小径/);
  await visible(room, handle, "小径");
});
