import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { createApp } from "@jiaoji/server";
import { afterAll, beforeAll, expect, it } from "vitest";
import { contactAccessLog } from "../src/db";
import { createContactModule } from "../src";
import { createContactBook } from "../src/public";
import { sources } from "./fixtures/model-club";

const origin = "https://exchange.test";
let testDb: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  testDb = await createTestDb();
  db = testDb.db as unknown as Db;
}, 60_000);
afterAll(async () => testDb?.pg.close());

function members() {
  const alice = randomUUID();
  const bob = randomUUID();
  const event_id = randomUUID();
  const key = randomUUID();
  const card = (id: string) => ({
    id,
    handle: id === alice ? "lin" : "he",
    displayName: id === alice ? "林墨" : "何研",
    status: "active",

    avatarUpdatedAt: new Date(2000),
  });
  const contacts = createContactModule(db, async (req) => req.headers.get("user"), origin, key, {
    ...sources(
      event_id,
      new Map([
        [alice, "林墨"],
        [bob, "何研"],
      ]),
    ),
    identity: { cards: async ({ ids }) => ({ cards: ids.map(card) }) },
  });
  const { app } = createApp([contacts]);
  const request = async (user: string, method: string, route: string, input?: unknown) =>
    app.request(`${origin}/api/contacts/${route}`, {
      method,
      headers: { origin, user, "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
  const send = async () => {
    const response = await request(alice, "POST", "requests", {
      target_id: bob,
      message: "  一起做海报  ",
    });
    expect(response.status).toBe(201);
    return ((await response.json()) as { id: string }).id;
  };
  return { alice, bob, book: createContactBook(db, key), request, send };
}

it("收件人忽略后，发起人只能看到已发送。收件人仍能看到介绍和主页链接", async () => {
  const { alice, bob, request, send } = members();
  const id = await send();
  const decision = await request(bob, "PATCH", `requests/${id}`, { decision: "ignored" });
  expect(decision.status).toBe(200);
  const sent = await request(alice, "GET", "inbox");
  expect(sent.headers.get("cache-control")).toBe("private, no-store");
  expect(await sent.json()).toMatchObject({
    outgoing: [{ id, status: "pending", targetId: bob, avatar_url: "/api/avatars/he?v=2000" }],
    contacts: [],
  });
  const received = await request(bob, "GET", "inbox");
  expect(await received.json()).toMatchObject({
    incoming: [
      { id, status: "ignored", requesterId: alice, profile_url: "/p/lin", message: "一起做海报" },
    ],
    contacts: [],
  });
});

it("同意后收件箱只给交换对象看已授权的渠道，并留下相应访问记录", async () => {
  const { alice, bob, book, request, send } = members();
  const channelId = await book.add(bob, {
    kind: "email",
    audience: "connected",
    label: "工作",
    value: "contact@example.test",
  });
  await book.add(bob, {
    kind: "email",
    audience: "owner",
    label: "个人",
    value: "private@example.test",
  });
  const id = await send();
  const pending = await request(alice, "GET", "inbox");
  expect(await pending.json()).toMatchObject({ contacts: [] });
  const decision = await request(bob, "PATCH", `requests/${id}`, { decision: "accepted" });
  expect(decision.status).toBe(200);
  const sent = await request(alice, "GET", "inbox");
  expect(((await sent.json()) as { contacts: unknown }).contacts).toEqual([
    {
      grant_id: id,
      user_id: bob,
      name: "何研",
      channels: [{ kind: "email", label: "工作", value: "contact@example.test" }],
    },
  ]);
  expect(await db.select().from(contactAccessLog)).toMatchObject([
    { viewerId: alice, ownerId: bob, channelId, context: "contact_grant" },
  ]);
});
