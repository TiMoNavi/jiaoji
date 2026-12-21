import { randomUUID } from "node:crypto";
import {
  contactAccessLog,
  contactChannels,
  contactGrants,
  eventMembers,
  events,
  profileSnapshots,
  userAvatars,
  users,
} from "@jiaoji/db";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { EMPTY_EVENT_INFO } from "@jiaoji/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { createContactModule } from "../src/contacts";
import { createSealer } from "../src/me/seal";

const origin = "https://jiaoji.test";

describe("介绍请求", () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>;
  let db: Db;
  let app: ReturnType<typeof createApp>["app"];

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

  async function user(name: string) {
    const id = randomUUID();
    await db.insert(users).values({ id, displayName: name, ageBand: "adult" });
    return id;
  }

  it("用户点击发送后创建待确认请求，重复提交不会重复发送", async () => {
    const requester = await user("小林");
    const target = await user("Berry");
    await db.update(users).set({ handle: "xiaolin" }).where(eq(users.id, requester));
    const eventId = randomUUID();
    await db.insert(events).values({
      id: eventId,
      createdBy: requester,
      info: { ...EMPTY_EVENT_INFO, title: "周末原型夜" },
    });
    await db.insert(eventMembers).values([
      { eventId, userId: requester, state: "active" },
      { eventId, userId: target, state: "active" },
    ]);
    await db.insert(profileSnapshots).values({
      userId: requester,
      data: { name: "小林", role: "产品运营", tags: ["访谈"], opening: "喜欢跑用户现场" },
    });
    await db.insert(userAvatars).values({
      userId: requester,
      contentType: "image/jpeg",
      bytes: new Uint8Array([0xff, 0xd8, 0xff]),
    });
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
      status: "pending",
    });

    const inbox = await app.request(`${origin}/api/contacts/inbox`, {
      headers: { "X-Test-User": target },
    });
    const pending = (await inbox.json()) as {
      incoming: { avatar_url: string | null }[];
      contacts: unknown[];
    };
    expect(pending.incoming[0]).not.toHaveProperty("profile");
    expect(pending.incoming[0]).toMatchObject({
      requesterHandle: "xiaolin",
      profile_url: "/p/xiaolin",
    });
    expect(pending.incoming[0]?.avatar_url).toContain("/api/avatars/xiaolin?v=");
    expect(pending.contacts).toHaveLength(0);

    const decision = await app.request(`${origin}/api/contacts/requests/${rows[0]!.id}`, {
      method: "PATCH",
      headers: { Origin: origin, "Content-Type": "application/json", "X-Test-User": target },
      body: JSON.stringify({ decision: "accepted" }),
    });
    expect(decision.status).toBe(200);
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
  });
});
