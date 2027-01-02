/* eslint-disable @typescript-eslint/no-explicit-any -- 测试里直接读 JSON 响应 */
import { eraseEventContent } from "@jiaoji/event/public";
import { eraseSignups } from "@jiaoji/signup/public";
import { eq } from "drizzle-orm";
import { users } from "@jiaoji/identity/db";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { createApp } from "@jiaoji/server";
import { randomUUID } from "node:crypto";
import { createSignupApi } from "./support/local/events";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createActivityModule } from "./support/local/activity";
import { createEventModule } from "./support/local/events";

const origin = "https://jiaoji.test";

describe("活动流程里的几条规则", { timeout: 30_000 }, () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>;
  let db: Db;
  let app: ReturnType<typeof createApp>["app"];
  let now = new Date("2027-03-19T10:00:00+08:00");
  let host: string;
  let ming: string;
  let eventId: string;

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
  const base = () => `/events/${eventId}/activities`;
  const act = (
    userId: string,
    id: string,
    action: string,
    input: unknown,
    request = randomUUID(),
  ) => call(userId, "POST", `${base()}/${id}/actions`, { action, input, request_id: request });

  async function user(name: string) {
    const id = randomUUID();
    await db.insert(users).values({ id, displayName: name, handle: `u${id.slice(0, 8)}` });
    return id;
  }

  beforeAll(async () => {
    testDb = await createTestDb();
    db = testDb.db as unknown as Db;
    const events = createEventModule(db, async (r) => r.headers.get("X-Test-User"), origin, {
      clock: () => now,
    });
    const activity = createActivityModule(db, async (r) => r.headers.get("X-Test-User"), origin, {
      clock: () => now,
    });
    app = createApp([events.register, activity.register]).app;
    [host, ming] = [await user("主办"), await user("小明")];
    const event = await ok(
      call(host, "POST", "/events", {
        title: "春季黑客松",
        description: "两天做出原型",
        starts_at: "2027-03-19T09:00:00+08:00",
        ends_at: "2027-03-20T18:00:00+08:00",
        location: "杭州",
      }),
    );
    eventId = event.id;
    const published = await ok(call(host, "POST", `/events/${eventId}/publish`));
    await ok(call(ming, "POST", `/invites/${published.code}/join`));
  }, 60_000);
  afterAll(async () => testDb?.pg.close());

  const newEvent = async (owner: string, extra: Record<string, unknown> = {}) => {
    const created = await ok(
      call(owner, "POST", "/events", {
        title: "规则",
        description: "规则",
        location: "杭州",
        starts_at: "2027-03-19T09:00:00+08:00",
        ends_at: "2027-03-20T18:00:00+08:00",
        ...extra,
      }),
    );
    return ok(call(owner, "POST", `/events/${created.id}/publish`));
  };
  const join = async (userId: string, code: string) =>
    ok(call(userId, "POST", `/invites/${code}/join`));

  it("移出的人：项目和投票不再计入比赛", async () => {
    const hong = await user("小红");
    const { code } = await ok(call(host, "GET", `/events/${eventId}`));
    await join(hong, code);
    const board = await ok(call(host, "POST", base(), { kind: "board" }));
    const contest = await ok(
      call(host, "POST", base(), {
        kind: "contest",
        links: { entries: board.id },
        config: {
          tracks: [],
          criteria: [{ id: randomUUID(), name: "总分", max: 10 }],
          scoring: "audience",
          judges: [],
          audience_votes: 3,
          closes_at: null,
        },
      }),
    );
    await ok(act(ming, board.id, "submit", { title: "小明的项目", summary: "", url: "" }));
    await ok(act(host, board.id, "submit", { title: "主办的示例", summary: "", url: "" }));
    const list = await ok(call(hong, "GET", base()));
    const entries = list.items.find((item: any) => item.id === contest.id).data.entries;
    for (const entry of entries) {
      await ok(act(hong, contest.id, "vote", { entry_id: entry.id, on: true }));
    }
    for (const id of [ming, hong]) {
      await ok(call(host, "PATCH", `/events/${eventId}/members/${id}`, { action: "remove" }));
    }
    const done = await ok(act(host, contest.id, "publish", {}));
    expect(done.data.results.map((row: any) => [row.title, row.votes])).toEqual([
      ["主办的示例", 0],
    ]);
  });

  it("拒绝之后可以重新申请", async () => {
    const event = await newEvent(host, { join_policy: "approval" });
    const applicant = await user("申请人");
    await join(applicant, event.code);
    await ok(call(host, "PATCH", `/events/${event.id}/members/${applicant}`, { action: "reject" }));
    expect((await join(applicant, event.code)).state).toBe("pending");
  });

  it("关闭候补改成直接加入后，按先后放行待审批的人，名额满了就停", async () => {
    const event = await newEvent(host, {
      join_policy: "approval",
      capacity: 1,
      waitlist_enabled: false,
    });
    const [first, second] = [await user("先来"), await user("后到")];
    await join(first, event.code);
    await join(second, event.code);
    await ok(call(host, "PATCH", `/events/${event.id}`, { join_policy: "open" }));
    expect((await join(first, event.code)).state).toBe("active");
    expect((await join(second, event.code)).state).toBe("pending");
  });

  it("名单认领不受名额限制", async () => {
    const event = await newEvent(host, { capacity: 1 });
    await join(await user("先报名"), event.code);
    const listed = await user("名单上的人");
    await createSignupApi(db, () => now).admit({
      event_id: event.id,
      user_id: listed,
      duties: [],
    });
    expect((await ok(call(host, "GET", `/events/${event.id}`))).member_count).toBe(2);
  });

  it("创建者注销后停止报名", async () => {
    const owner = await user("要注销的主办");
    const event = await newEvent(owner);
    await db.update(users).set({ status: "deleting" }).where(eq(users.id, owner));
    await eraseSignups(db, owner);
    await eraseEventContent(db, null, owner);
    const refused = await call(await user("晚来的"), "POST", `/invites/${event.code}/join`);
    expect(refused.status).toBe(409);
  });

  it("活动结束后只有主办方能补录", async () => {
    const event = await newEvent(host);
    const who = await user("到场的人");
    await join(who, event.code);
    const root = `/events/${event.id}/activities`;
    const checkin = await ok(call(host, "POST", root, { kind: "checkin" }));
    const board = await ok(call(host, "POST", root, { kind: "board" }));
    const before = now;
    now = new Date("2027-04-01T10:00:00+08:00");
    const run = (userId: string, id: string, action: string, input: unknown) =>
      call(userId, "POST", `${root}/${id}/actions`, { action, input, request_id: randomUUID() });
    await ok(run(host, checkin.id, "mark", { user_id: who, present: true }));
    const late = await run(who, board.id, "submit", { title: "迟交", summary: "", url: "" });
    expect(late.status).toBe(409);
    now = before;
  });
});
