/** 注销删除：删完之后，这个人的数据只能留在明确列出的地方，别人的数据一条不少。 */
import * as shared from "@jiaoji/db";
import * as agent from "@jiaoji/agent/db";
import * as contact from "@jiaoji/contact/db";
import * as event from "@jiaoji/event/db";
import * as signup from "@jiaoji/signup/db";
import * as identity from "@jiaoji/identity/db";
import * as material from "@jiaoji/material/db";
import * as profile from "@jiaoji/profile/db";
import { createTestDb } from "@jiaoji/db/testing";
import type { Db } from "@jiaoji/db";
import { EMPTY_EVENT_INFO } from "@jiaoji/schema";
import { eq, getTableColumns, getTableName } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { erasers } from "./support/erasure";

/** 注销后仍然保留的引用，每一项都要有理由 */
const KEPT: Record<string, string> = {
  "consents.userId": "同意记录是法律证明（08 第 285 行）",
  "events.createdBy": "主办过的活动不随账号删除（13 第 12 节，待定）",
  "event_members.userId": "只保留本人主办活动里的那条",
  "contact_access_log.viewerId": "别人联系方式的访问审计",
};

const schema = {
  ...shared,
  ...agent,
  ...contact,
  ...event,
  ...identity,
  ...material,
  ...profile,
  ...signup,
};

/** 带用户编号的列名 */
const USER_COLUMNS = [
  "userId",
  "ownerId",
  "viewerId",
  "requesterId",
  "targetId",
  "authorId",
  "uploaderId",
  "createdBy",
];

const userColumns = () =>
  Object.values(schema as Record<string, unknown>)
    .filter((value): value is PgTable => value instanceof PgTable)
    .flatMap((table) =>
      Object.entries(getTableColumns(table))
        .filter(([name]) => USER_COLUMNS.includes(name))
        .map(([name, column]) => ({ table, column, key: `${getTableName(table)}.${name}` })),
    );

async function createParticipants(db: Db) {
  const [leaving, staying] = await db
    .insert(schema.users)
    .values([
      { displayName: "要走的人", handle: "leaving", status: "deleting" },
      { displayName: "留下的人", handle: "staying" },
    ])
    .returning();
  for (const user of [leaving!, staying!]) {
    const userId = user.id;
    await db.insert(schema.identities).values({ userId, provider: "logto", subject: userId });
    await db
      .insert(schema.consents)
      .values({ userId, purpose: "terms", policyVersion: "1", grantedAt: new Date() });
    await db
      .insert(schema.userAvatars)
      .values({ userId, contentType: "image/png", bytes: new Uint8Array([1]) });
    await db.insert(schema.contactChannels).values({ userId, kind: "wechat", audience: "owner" });
    const [chat] = await db
      .insert(schema.conversations)
      .values({ userId, module: "profile" })
      .returning();
    await db.insert(schema.messages).values({ conversationId: chat!.id, content: "你好" });
    await db
      .insert(schema.materials)
      .values({ userId, kind: "file", status: "ready", storageKey: `files/${userId}` });
  }
  return { leaving: leaving!, staying: staying! };
}

type Participant = typeof schema.users.$inferSelect;

async function createSharedEvents(db: Db, leaving: Participant, staying: Participant) {
  // 两场活动：一场是要走的人主办的，一场是留下的人主办的；两人都在里面发帖互评
  const [mine, theirs] = await db
    .insert(schema.events)
    .values([leaving, staying].map((user) => ({ createdBy: user.id, info: EMPTY_EVENT_INFO })))
    .returning();
  for (const event of [mine!, theirs!]) {
    for (const user of [leaving, staying]) {
      await db.insert(schema.eventMembers).values({
        eventId: event.id,
        userId: user.id,
        state: "active",
        // 创建者在报名记录里就是主办方
        role: user.id === event.createdBy ? "organizer" : "member",
      });
      const [post] = await db
        .insert(schema.eventPosts)
        .values({ eventId: event.id, authorId: user.id, body: "帖子" })
        .returning();
      await db
        .insert(schema.eventPostComments)
        .values({ postId: post!.id, authorId: staying.id, body: "评论" });
    }
  }
  return mine!.id;
}

async function eraseAccount(db: Db, userId: string) {
  const removed: string[] = [];
  const run = erasers({
    materials: { delete: async (key) => removed.push(key) },
    objects: { delete: async () => {} },
  });
  await db.transaction(async (tx) => {
    for (const erase of Object.values(run)) await erase(tx, userId);
  });
  return removed;
}

async function verifyReferences(db: Db, userId: string) {
  for (const { table, column, key } of userColumns()) {
    if (key in KEPT) continue;
    const left = await db.select().from(table).where(eq(column, userId));
    expect(left, `${key} 还有注销用户的数据`).toEqual([]);
  }
  const [account] = await db.select().from(schema.users).where(eq(schema.users.id, userId));
  expect(account).toMatchObject({ displayName: "已注销用户", handle: null });
  expect(account).not.toHaveProperty("ageBand");
}

async function verifyPreservedData(db: Db, staying: Participant) {
  for (const table of [
    schema.identities,
    schema.userAvatars,
    schema.contactChannels,
    schema.conversations,
    schema.materials,
  ]) {
    const left = await db.select().from(table).where(eq(table.userId, staying.id));
    expect(left).toHaveLength(1);
  }
  expect(await db.select().from(schema.messages)).toHaveLength(1);
  // 本人的帖子连同下面的评论删掉；别人的帖子和评论还在
  expect(await db.select().from(schema.eventPosts)).toHaveLength(2);
  expect(await db.select().from(schema.eventPostComments)).toHaveLength(2);
}

describe("注销删除", { timeout: 30_000 }, () => {
  it("删掉本人的数据，保留清单之外不留任何引用，别人的数据不动", async () => {
    const testDb = await createTestDb();
    try {
      const db = testDb.db as unknown as Db;
      const { leaving, staying } = await createParticipants(db);
      const eventId = await createSharedEvents(db, leaving, staying);
      // 右滑后补过一句的待处理请求与初次右滑标记，都随账号清除。
      await db.insert(schema.contactGrants).values({
        requesterId: leaving.id,
        targetId: staying.id,
        eventId,
        initiallyBlank: true,
        message: "一起看看地图吗？",
        via: "request",
        status: "pending",
      });
      const removed = await eraseAccount(db, leaving.id);
      expect(removed).toEqual([`files/${leaving.id}`]);
      await verifyReferences(db, leaving.id);
      await verifyPreservedData(db, staying);
      // 主办的活动和自己的主办人身份保留，别人活动里的成员记录删掉
      const memberships = await db
        .select()
        .from(schema.eventMembers)
        .where(eq(schema.eventMembers.userId, leaving.id));
      expect(memberships.map((row) => row.eventId)).toEqual([eventId]);
    } finally {
      await testDb.pg.close();
    }
  });
});
