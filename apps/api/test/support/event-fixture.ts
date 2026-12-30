import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { createModelDrafter } from "@jiaoji/event";
import { users } from "@jiaoji/identity/db";
import { type EventEdit, OwnedEvent } from "@jiaoji/schema";
import { createApp, createMemoryObjectStore } from "@jiaoji/server";
import { afterAll, beforeAll, expect } from "vitest";
import { createEventModule } from "./local/events";

export const origin = "https://jiaoji.test";
export const now = new Date("2026-12-11T00:00:00Z");
export const complete: EventEdit = {
  title: "智能硬件黑客松",
  description: "48 小时做出能摸得到的原型。",
  starts_at: "2027-03-20T09:00:00+08:00",
  ends_at: "2027-03-21T18:00:00+08:00",
  location: "杭州未来科技城",
  kind: "hackathon",
  audience: "只给 AI 看的人群描述",
};

function start(db: Db) {
  let sentToModel = "";
  const objects = createMemoryObjectStore();
  // 测试里直接用请求头表示当前用户
  const events = createEventModule(
    db,
    async (request) => request.headers.get("X-Test-User"),
    origin,
    {
      clock: () => now,
      objects,
      drafter: createModelDrafter({
        baseUrl: "https://model.test/v1",
        key: "test",
        model: "test",
        request: async (_url, init) => {
          sentToModel = String(init?.body);
          const content = JSON.stringify({
            title: "硬件黑客松",
            subtitle: "动手做出来",
            keywords: ["硬件", "组队", "路演", "原型", "多出来的"],
            description: "两天做出一个原型。",
            audience: "开发者",
            kind: "hackathon",
            location: "模型编的地点",
          });
          return Response.json({ choices: [{ message: { content } }] });
        },
      }),
    },
  );
  const app = createApp([events.register]).app;
  return { db, app, objects, events, modelRequest: () => sentToModel };
}

export function useEventFixture() {
  let memory: Awaited<ReturnType<typeof createTestDb>>;
  let server: ReturnType<typeof start>;
  beforeAll(async () => {
    memory = await createTestDb();
    server = start(memory.db as unknown as Db);
  }, 60_000);
  afterAll(async () => memory?.pg.close());
  return requests(() => server);
}

function requests(server: () => ReturnType<typeof start>) {
  async function person(name: string) {
    const id = randomUUID();
    await server().db.insert(users).values({ id, displayName: name });
    return id;
  }

  function call(userId: string | null, method: string, path: string, body?: unknown) {
    return server().app.request(`${origin}/api${path}`, {
      method,
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        ...(userId ? { "X-Test-User": userId } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  }

  async function create(owner: string, edit: EventEdit = complete) {
    const response = await call(owner, "POST", "/events", edit);
    expect(response.status).toBe(201);
    return OwnedEvent.parse(await response.json());
  }

  async function published(owner: string, edit: EventEdit = complete) {
    const draft = await create(owner, edit);
    const response = await call(owner, "POST", `/events/${draft.id}/publish`);
    expect(response.status).toBe(200);
    return OwnedEvent.parse(await response.json());
  }

  return { server, person, call, create, published };
}
