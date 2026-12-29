/** 活动板块与活动同进程，身份仍要向账号核实。 */
import { type Db } from "@jiaoji/db";
import { ACTIVITY_ROLE, hostRole, roleStatements } from "@jiaoji/db/roles";
import { createTestDb } from "@jiaoji/db/testing";
import { events } from "@jiaoji/event/db";
import { eventMembers } from "@jiaoji/signup/db";
import { users } from "@jiaoji/identity/db";
import {
  ACTIVITY_INTERNAL,
  ACTIVITY_TOOLS,
  EMPTY_EVENT_INFO,
  TOOL_INTERNAL,
  toMcpToolName,
} from "@jiaoji/schema";
import { internalClient } from "@jiaoji/service-kit";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { isolatedEventApp } from "./support/local/events";

const origin = "http://web.test";

let core: Awaited<ReturnType<typeof createTestDb>>;
let own: Awaited<ReturnType<typeof createTestDb>>;
let group: ReturnType<typeof isolatedEventApp>;
const host = randomUUID();
const ming = randomUUID();
const outsider = randomUUID();
let eventId: string;

beforeAll(async () => {
  core = await createTestDb();
  own = await createTestDb();
  const db = own.db as unknown as Db;
  await (core.db as unknown as Db).insert(users).values(
    [host, ming, outsider].map((id, i) => ({
      id,
      displayName: `人${i}`,
      handle: `p${id.slice(0, 8)}`,
    })),
  );
  const [event] = await db
    .insert(events)
    .values({ info: { ...EMPTY_EVENT_INFO, title: "场" }, status: "published", createdBy: host })
    .returning();
  eventId = event!.id;
  await db.insert(eventMembers).values([
    { eventId, userId: host, role: "organizer", state: "active" },
    { eventId, userId: ming, state: "active" },
  ]);
  for (const statement of roleStatements) await own.pg.exec(statement);
  await own.pg.exec("SET ROLE " + hostRole("event"));
  group = isolatedEventApp(db, core.db as unknown as Db, origin);
}, 90_000);

afterAll(async () => {
  await core?.pg.close();
  await own?.pg.close();
});

const as = (userId: string, path: string, method = "GET", body?: unknown) =>
  group.app.request(path, {
    method,
    headers: { Cookie: userId, Origin: origin, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });

it("受限账号下开板块；别的服务经内部接口问范围；碰不到活动表", async () => {
  const base = `/api/events/${eventId}/activities`;
  expect((await as(ming, base, "POST", { kind: "team" })).status).toBe(403);
  expect((await as(host, base, "POST", { kind: "team" })).status).toBe(201);
  expect((await as(ming, base)).status).toBe(200);
  expect((await as(outsider, base)).status).toBe(404);
  const activity = internalClient("activity", ACTIVITY_INTERNAL, group.at("match"));
  const free = await activity.pool({ event_id: eventId, scope: "no_team" });
  expect(free.ids!.sort()).toEqual([host, ming].sort());
  await expect(own.pg.query("select * from identity.users")).rejects.toThrow(/permission denied/);
  try {
    await own.pg.exec("SET ROLE " + ACTIVITY_ROLE);
    await expect(own.pg.query("select * from event.events")).rejects.toThrow(/permission denied/);
  } finally {
    await own.pg.exec("SET ROLE " + hostRole("event"));
  }
});

it("AI 工具经内部接口提供给 agent", async () => {
  const { tools } = await internalClient("tools", TOOL_INTERNAL, group.at("agent")).list({});
  expect(
    tools
      .map((tool) => tool.definition.name)
      .filter((name) => !name.startsWith("event_"))
      .sort(),
  ).toEqual(ACTIVITY_TOOLS.map((tool) => toMcpToolName(tool.name)).sort());
});
