/* eslint-disable @typescript-eslint/no-explicit-any -- 测试里直接读 JSON 响应 */
import { users } from "@jiaoji/identity/db";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { createApp } from "@jiaoji/server";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createActivityModule } from "./support/local/activity";
import { createEventModule } from "./support/local/events";

const origin = "https://jiaoji.test";

describe("活动里的多种身份", { timeout: 30_000 }, () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>;
  let db: Db;
  let app: ReturnType<typeof createApp>["app"];
  let owner: string;
  let admin: string;
  let staff: string;
  let guest: string;
  let eventId: string;
  let code: string;

  const call = (userId: string, method: string, path: string, body?: unknown) =>
    app.request(`${origin}/api${path}`, {
      method,
      headers: { Origin: origin, "Content-Type": "application/json", "X-Test-User": userId },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  const ok = async (response: Response | Promise<Response>) => {
    const res = await response;
    const data = res.status === 204 ? null : ((await res.json()) as any);
    expect(res.ok, JSON.stringify(data)).toBe(true);
    return data;
  };
  const status = async (response: Response | Promise<Response>) => (await response).status;
  const setDuties = (by: string, target: string, duties: string[]) =>
    call(by, "PUT", `/events/${eventId}/members/${target}/duties`, { duties });

  async function user(name: string) {
    const id = randomUUID();
    await db
      .insert(users)
      .values({ id, displayName: name, handle: `u${id.slice(0, 8)}`, ageBand: "adult" });
    return id;
  }

  beforeAll(async () => {
    testDb = await createTestDb();
    db = testDb.db as unknown as Db;
    const events = createEventModule(db, async (r) => r.headers.get("X-Test-User"), origin, {
      clock: () => new Date("2027-03-19T10:00:00+08:00"),
    });
    const activity = createActivityModule(db, async (r) => r.headers.get("X-Test-User"), origin, {
      clock: () => new Date("2027-03-19T10:00:00+08:00"),
    });
    app = createApp([events.register, activity.register]).app;
    [owner, admin, staff, guest] = [
      await user("老师"),
      await user("班长"),
      await user("志愿者"),
      await user("嘉宾"),
    ];
    const event = await ok(
      call(owner, "POST", "/events", {
        title: "学院开放日",
        description: "开放日",
        starts_at: "2027-03-19T09:00:00+08:00",
        ends_at: "2027-03-19T18:00:00+08:00",
        location: "一号楼",
      }),
    );
    eventId = event.id;
    expect(event.is_owner).toBe(true);
    code = (await ok(call(owner, "POST", `/events/${eventId}/publish`))).code;
    for (const id of [admin, staff, guest]) await ok(call(id, "POST", `/invites/${code}/join`));
  }, 60_000);
  afterAll(async () => testDb?.pg.close());

  it("普通成员看不到管理信息，也不能给自己加身份", async () => {
    expect(await status(call(admin, "GET", `/events/${eventId}`))).toBe(404);
    expect(await status(setDuties(admin, admin, ["admin"]))).toBe(404);
  });

  it("管理员能管理，但不能结束、删除、复制，也不能任免管理员", async () => {
    await ok(setDuties(owner, admin, ["admin", "judge"]));
    const seen = await ok(call(admin, "GET", `/events/${eventId}`));
    expect(seen.is_owner).toBe(false);
    await ok(call(admin, "PATCH", `/events/${eventId}`, { announcement: "改到二号楼" }));
    await ok(call(admin, "POST", `/events/${eventId}/activities`, { kind: "checkin" }));
    expect(await status(call(admin, "POST", `/events/${eventId}/end`))).toBe(403);
    expect(await status(call(admin, "POST", `/events/${eventId}/duplicate`))).toBe(403);
    expect(await status(call(admin, "DELETE", `/events/${eventId}`))).toBe(403);
    expect(await status(setDuties(admin, staff, ["admin"]))).toBe(403);
    expect(await status(setDuties(admin, admin, []))).toBe(403);
    await ok(setDuties(admin, staff, ["staff"]));
    await ok(setDuties(admin, guest, ["guest"]));
    const mine = await ok(call(admin, "GET", "/events"));
    expect(mine.organized.map((e: any) => e.id)).toContain(eventId);
  });

  it("工作人员能补签和开签到大屏，改不了活动", async () => {
    const list = await ok(call(staff, "GET", `/events/${eventId}/activities`));
    expect(list).toMatchObject({ role: "member", participant: true, onsite: true });
    const base = `/events/${eventId}/activities/${list.items[0].id}`;
    await ok(call(staff, "GET", `${base}/code`));
    const view = await ok(
      call(staff, "POST", `${base}/actions`, {
        action: "mark",
        input: { user_id: guest, present: true },
        request_id: randomUUID(),
      }),
    );
    expect(view.data.present.map((p: any) => p.user_id)).toEqual([guest]);
    expect(await status(call(staff, "PATCH", `/events/${eventId}`, { announcement: "x" }))).toBe(
      404,
    );
    expect(await status(call(guest, "GET", `${base}/code`))).toBe(403);
  });

  it("移出或退出后身份清空，重新进来不带回", async () => {
    // 管理员移出另一个管理员要创建者本人
    await ok(setDuties(owner, staff, ["admin"]));
    const remove = call(admin, "PATCH", `/events/${eventId}/members/${staff}`, {
      action: "remove",
    });
    expect(await status(remove)).toBe(403);
    await ok(call(admin, "POST", `/events/${eventId}/leave`));
    expect(await status(call(admin, "GET", `/events/${eventId}`))).toBe(404);
    await ok(call(admin, "POST", `/invites/${code}/join`));
    expect(await status(call(admin, "GET", `/events/${eventId}`))).toBe(404);
  });
});
