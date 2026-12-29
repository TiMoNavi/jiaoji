/** 单进程装配真实活动模块。账号放在另一个内存库，活动数据库角色不具备账号表权限。 */
import { randomUUID } from "node:crypto";
import { users } from "@jiaoji/identity/db";
import type { Db } from "@jiaoji/db";
import { EVENT_ROLE, SIGNUP_ROLE, hostRole, roleStatements } from "@jiaoji/db/roles";
import { createTestDb } from "@jiaoji/db/testing";
import {
  EVENT_CHAT_INTERNAL,
  SIGNUP_DIRECTORY,
  SIGNUP_INTERNAL,
  TOOL_INTERNAL,
  ACTIVITY_TOOLS,
  toMcpToolName,
} from "@jiaoji/schema";
import { internalClient } from "@jiaoji/service-kit";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isolatedEventApp } from "./support/local/events";

const origin = "http://web.test";
let core: Awaited<ReturnType<typeof createTestDb>>;
let own: Awaited<ReturnType<typeof createTestDb>>;
let group: ReturnType<typeof isolatedEventApp>;
const alice = randomUUID();
const bob = randomUUID();

async function prepareServices() {
  core = await createTestDb();
  own = await createTestDb();
  await (core.db as unknown as Db).insert(users).values([
    { id: alice, displayName: "甲", handle: "alice" },
    { id: bob, displayName: "乙", handle: "bob" },
  ]);
  for (const statement of roleStatements) await own.pg.exec(statement);
  await own.pg.exec("SET ROLE " + hostRole("event"));
  group = isolatedEventApp(own.db as unknown as Db, core.db as unknown as Db, origin);
}

const callAs = (caller: Parameters<typeof group.at>[0]) =>
  internalClient("signup", SIGNUP_INTERNAL, group.at(caller));
const as = (userId: string, path: string, method = "GET", body?: unknown) =>
  group.app.request(path, {
    method,
    headers: { Cookie: userId, Origin: origin, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });

async function verifyIsolatedMembership() {
  const created = await as(alice, "/api/events", "POST", {
    title: "读书会",
    description: "周末读书",
    starts_at: new Date(Date.now() + 3600_000).toISOString(),
    ends_at: new Date(Date.now() + 7200_000).toISOString(),
    location: "一楼",
    organizer_name: "甲",
  });
  expect(created.status).toBe(201);
  const { id } = (await created.json()) as { id: string };
  const published = await as(alice, `/api/events/${id}/publish`, "POST");
  const { code } = (await published.json()) as { code: string };

  const signups = callAs("api");
  expect(await signups.join({ user_id: bob, code })).toEqual({ state: "active" });
  expect(await signups.sharedEvent({ a: alice, b: bob })).toEqual({ event_id: id });
  expect((await callAs("profile").activeMembers({ event_id: id })).ids.sort()).toEqual(
    [alice, bob].sort(),
  );
  expect(await callAs("agent").currentEvent({ user_id: bob })).toEqual({ event_id: id });
  const directory = internalClient("signup", SIGNUP_DIRECTORY, group.at("api"));
  const { items } = await directory.members({ user_id: alice, event_id: id });
  expect(items.map((item) => item.user_id).sort()).toEqual([alice, bob].sort());
  expect(items.every((item) => !("has_profile" in item))).toBe(true);
  expect((await as(alice, "/api/events/" + id + "/members")).status).toBe(404);
  // 人数来自本进程的报名模块
  const mine = (await (await as(alice, `/api/events/${id}`)).json()) as { member_count: number };
  expect(mine.member_count).toBe(1);
  await expect(own.pg.query("select * from identity.users")).rejects.toThrow(/permission denied/);
  await expect(own.pg.query("select * from contact.contact_channels")).rejects.toThrow(
    /permission denied/,
  );
}

async function verifyModuleRoles() {
  try {
    await own.pg.exec("SET ROLE " + EVENT_ROLE);
    await expect(own.pg.query("select * from signup.event_members")).rejects.toThrow(
      /permission denied/,
    );
    await own.pg.exec("SET ROLE " + SIGNUP_ROLE);
    await expect(own.pg.query("select * from event.events")).rejects.toThrow(/permission denied/);
  } finally {
    await own.pg.exec("SET ROLE " + hostRole("event"));
  }
}

async function verifyEventTools() {
  const { tools } = await internalClient("tools", TOOL_INTERNAL, group.at("agent")).list({});
  expect(tools.map((tool) => tool.definition.name).sort()).toEqual(
    [
      "event_get_draft",
      "event_propose",
      ...ACTIVITY_TOOLS.map((tool) => toMcpToolName(tool.name)),
    ].sort(),
  );
}

describe("活动和报名使用同一进程", () => {
  beforeAll(prepareServices, 90_000);
  afterAll(async () => {
    await core?.pg.close();
    await own?.pg.close();
  });
  it("受限账号下建活动、发布、报名；一次事务可见成员与活动", verifyIsolatedMembership);

  it("各模块保留原有数据库角色隔离", verifyModuleRoles);
  it("AI 工具经内部接口提供给 agent", verifyEventTools);
  it("新建对话草稿只允许具名对话进程，拒绝入口和找人代办", async () => {
    const chat = internalClient("event", EVENT_CHAT_INTERNAL, group.at("agent"));
    const { event_id } = await chat.createChatDraft({ user_id: alice });
    await expect(chat.chatAccess({ user_id: alice, event_id })).resolves.toEqual({});
    await expect(chat.chatAccess({ user_id: bob, event_id })).rejects.toMatchObject({
      code: "not_found",
    });
    for (const caller of ["api", "match"] as const) {
      const denied = internalClient("event", EVENT_CHAT_INTERNAL, group.at(caller));
      await expect(denied.createChatDraft({ user_id: alice })).rejects.toThrow("401");
      await expect(denied.chatAccess({ user_id: alice, event_id })).rejects.toThrow("401");
      await expect(
        denied.chat({ user_id: alice, event_id, conversation_id: randomUUID() }),
      ).rejects.toThrow("401");
    }
  });
});
