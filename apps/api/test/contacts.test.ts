import { randomUUID } from "node:crypto";
import { contactAccessLog, contactChannels, contactGrants } from "@jiaoji/contact/db";
import { events } from "@jiaoji/event/db";
import { eventMembers } from "@jiaoji/signup/db";
import { userAvatars, users } from "@jiaoji/identity/db";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { EMPTY_EVENT_INFO } from "@jiaoji/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "@jiaoji/server";
import { createContactModule } from "./support/local/contacts";
import { createSealer } from "@jiaoji/contact/seal";

const origin = "https://jiaoji.test";

let testDb: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
let app: ReturnType<typeof createApp>["app"];

describe("好友申请", () => {
  beforeAll(async () => {
    testDb = await createTestDb();
    db = testDb.db as unknown as Db;
    app = createApp([
      createContactModule(
        db,
        async (request) => request.headers.get("X-Test-User"),
        origin,
        "test-contact-key-0123456789-0123456789",
      ),
    ]).app;
  }, 60_000);
  afterAll(async () => testDb?.pg.close());

  it("本人发送后只建立一条待处理记录，消息中点一次同意就能互看好友渠道", async () => {
    const requester = await user("小林");
    const target = await user("Berry");
    const eventId = await join(requester, target);
    await channels(requester, target);
    const sentId = await apply(requester, target, eventId);
    const id = await checkInbox(target, sentId);
    await accept(target, id);
    await exchanged(requester, target);
  });
});

async function user(name: string) {
  const id = randomUUID();
  await db.insert(users).values({ id, displayName: name });
  return id;
}

async function join(requester: string, target: string) {
  await db.update(users).set({ handle: "xiaolin" }).where(eq(users.id, requester));
  const eventId = randomUUID();
  await db.insert(events).values({
    id: eventId,
    createdBy: requester,
    status: "published",
    info: { ...EMPTY_EVENT_INFO, title: "周末原型夜" },
  });
  await db.insert(eventMembers).values([
    { eventId, userId: requester, state: "active", joinedAt: new Date() },
    { eventId, userId: target, state: "active", joinedAt: new Date() },
  ]);
  await db.insert(userAvatars).values({
    userId: requester,
    contentType: "image/jpeg",
    bytes: new Uint8Array([0xff, 0xd8, 0xff]),
  });
  return eventId;
}

async function channels(requester: string, target: string) {
  const sealer = createSealer("test-contact-key-0123456789-0123456789");
  await db.insert(contactChannels).values([
    {
      userId: requester,
      kind: "wechat_id",
      label: "工作微信",
      valueCiphertext: sealer.seal("lin_wechat"),
      audience: "connected",
    },
    {
      userId: requester,
      kind: "phone",
      label: "私人手机号",
      valueCiphertext: sealer.seal("13812345678"),
      audience: "owner",
    },
  ]);
  await db.insert(contactChannels).values({
    userId: target,
    kind: "wechat_id",
    label: "活动微信",
    valueCiphertext: sealer.seal("berry_wechat"),
    audience: "connected",
  });
}

async function apply(requester: string, target: string, eventId: string) {
  const call = () =>
    app.request(`${origin}/api/contacts/requests`, {
      method: "POST",
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        "X-Test-User": requester,
      },
      body: JSON.stringify({ target_id: target, message: "想聊聊你怎么做用户访谈。" }),
    });
  const first = await call();
  expect(first.status).toBe(201);
  expect(await first.json()).toMatchObject({ status: "pending", already_sent: false });
  const second = await call();
  expect(second.status).toBe(200);
  expect(await second.json()).toMatchObject({ status: "pending", already_sent: true });
  const rows = await db
    .select()
    .from(contactGrants)
    .where(eq(contactGrants.requesterId, requester));
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    targetId: target,
    eventId,
    message: "想聊聊你怎么做用户访谈。",
    supplemented: false,
    status: "pending",
  });
  return rows[0]!.id;
}

async function checkInbox(target: string, sentId: string) {
  const inbox = await app.request(`${origin}/api/contacts/inbox`, {
    headers: { "X-Test-User": target },
  });
  const pending = (await inbox.json()) as {
    incoming: { id: string; avatar_url: string | null }[];
    contacts: unknown[];
  };
  expect(pending.incoming[0]).not.toHaveProperty("profile");
  expect(pending).toMatchObject({ pending_limit: 20 });
  expect(pending.incoming[0]).toMatchObject({
    id: sentId,
    message: "想聊聊你怎么做用户访谈。",
    supplemented: false,
    requesterHandle: "xiaolin",
    profile_url: "/p/xiaolin",
  });
  expect(pending.incoming[0]?.avatar_url).toContain("/api/avatars/xiaolin?v=");
  expect(pending.contacts).toHaveLength(0);
  return pending.incoming[0]!.id;
}

async function accept(target: string, id: string) {
  const decision = await app.request(`${origin}/api/contacts/requests/${id}`, {
    method: "PATCH",
    headers: { Origin: origin, "Content-Type": "application/json", "X-Test-User": target },
    body: JSON.stringify({ decision: "accepted" }),
  });
  expect(decision.status).toBe(200);
  expect(await decision.json()).toEqual({ id, status: "accepted" });
}

async function exchanged(requester: string, target: string) {
  const acceptedInbox = await app.request(`${origin}/api/contacts/inbox`, {
    headers: { "X-Test-User": target },
  });
  const acceptedData = (await acceptedInbox.json()) as {
    contacts: { channels: { value: string }[] }[];
  };
  expect(acceptedData.contacts[0]?.channels.map((channel) => channel.value)).toContain(
    "lin_wechat",
  );
  expect(acceptedData.contacts[0]?.channels.map((channel) => channel.value)).not.toContain(
    "13812345678",
  );
  const requesterInbox = await app.request(`${origin}/api/contacts/inbox`, {
    headers: { "X-Test-User": requester },
  });
  const requesterData = (await requesterInbox.json()) as {
    outgoing: { status: string }[];
    contacts: { channels: { value: string }[] }[];
  };
  expect(requesterData.outgoing[0]?.status).toBe("accepted");
  expect(requesterData.contacts[0]?.channels.map((channel) => channel.value)).toContain(
    "berry_wechat",
  );
  expect(await db.select().from(contactAccessLog)).toHaveLength(2);
}
