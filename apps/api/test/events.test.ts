import { randomUUID } from "node:crypto";
import { eventProfiles } from "@jiaoji/event/db";
import { outbox } from "@jiaoji/db";
import { publishProfile, withdrawProfile } from "./support/local/publication";
import { users } from "@jiaoji/identity/db";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import {
  EventContext,
  EventPeople,
  InviteCode,
  MyEvents,
  OwnedEvent,
  PublicEvent,
} from "@jiaoji/schema";
import type { EventEdit } from "@jiaoji/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp, createMemoryObjectStore } from "@jiaoji/server";
import { createEventModule } from "./support/local/events";
import { createModelDrafter } from "@jiaoji/event";
import { expectEnrollmentEvents } from "./support/entry-updates";

const origin = "https://jiaoji.test";
const now = new Date("2026-12-11T00:00:00Z");
const complete: EventEdit = {
  title: "智能硬件黑客松",
  description: "48 小时做出能摸得到的原型。",
  starts_at: "2027-03-20T09:00:00+08:00",
  ends_at: "2027-03-21T18:00:00+08:00",
  location: "杭州未来科技城",
  kind: "hackathon",
  audience: "只给 AI 看的人群描述",
};

describe("活动", () => {
  let sentToModel = "";
  let testDb: Awaited<ReturnType<typeof createTestDb>>;
  let db: Db;
  let app: ReturnType<typeof createApp>["app"];
  let events: ReturnType<typeof createEventModule>;
  const objects = createMemoryObjectStore();

  beforeAll(async () => {
    testDb = await createTestDb();
    db = testDb.db as unknown as Db;
    // 测试里直接用请求头表示当前用户
    events = createEventModule(db, async (request) => request.headers.get("X-Test-User"), origin, {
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
    });
    app = createApp([events.register]).app;
  }, 60_000);

  afterAll(async () => testDb?.pg.close());

  async function person(name: string) {
    const id = randomUUID();
    await db.insert(users).values({ id, displayName: name });
    return id;
  }

  function call(userId: string | null, method: string, path: string, body?: unknown) {
    return app.request(`${origin}/api${path}`, {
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

  it("草稿可以只填一部分，缺必填项时不能发布", async () => {
    const owner = await person("主办方");
    const draft = await create(owner, { title: "还没想好" });
    expect(draft).toMatchObject({ status: "draft", code: null });
    const response = await call(owner, "POST", `/events/${draft.id}/publish`);
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      error: { details: { missing: ["简介", "开始时间", "结束时间", "地点"] } },
    });
  });

  it("背景图仅主办方可上传，公开海报可读，替换和移除会清理旧图片", async () => {
    const owner = await person("海报主办方");
    const guest = await person("访客");
    const event = await published(owner);
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0x01]);
    const unauthorized = await app.request(`${origin}/api/events/${event.id}/poster`, {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "image/jpeg", "X-Test-User": guest },
      body: jpeg,
    });
    expect(unauthorized.status).toBe(404);
    const changed = await app.request(`${origin}/api/events/${event.id}/poster`, {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "image/jpeg", "X-Test-User": owner },
      body: jpeg,
    });
    expect(changed.status).toBe(200);
    const owned = OwnedEvent.parse(await changed.json());
    expect(owned.settings.poster_id).toBeTruthy();
    const publicPage = PublicEvent.parse(
      await (await app.request(`${origin}/api/invites/${event.code}`)).json(),
    );
    expect(publicPage.settings.poster_id).toBe(owned.settings.poster_id);
    const publicImage = await app.request(
      `${origin}/api/invites/${event.code}/poster/${owned.settings.poster_id}`,
    );
    expect(publicImage.status).toBe(200);
    expect(publicImage.headers.get("Content-Type")).toBe("image/jpeg");
    expect(new Uint8Array(await publicImage.arrayBuffer())).toEqual(jpeg);
    const oldKeys = objects.keys();
    expect(oldKeys).toHaveLength(1);
    await app.request(`${origin}/api/events/${event.id}/poster`, {
      method: "DELETE",
      headers: { Origin: origin, "X-Test-User": owner },
    });
    expect(objects.keys()).toEqual([]);
    expect(
      (
        await app.request(`${origin}/api/events/${event.id}/poster/${owned.settings.poster_id}`, {
          headers: { "X-Test-User": owner },
        })
      ).status,
    ).toBe(404);
  });

  it("结束时间不能早于开始时间", async () => {
    const owner = await person("主办方");
    const response = await call(owner, "POST", "/events", {
      ...complete,
      ends_at: "2027-03-19T18:00:00+08:00",
    });
    expect(response.status).toBe(422);
  });

  it("发布后生成邀请码和活动档案，AI 读得到简介和面向人群", async () => {
    const owner = await person("主办方");
    const event = await published(owner);
    expect(InviteCode.safeParse(event.code).success).toBe(true);
    const context = EventContext.parse(await events.read.context(event.id));
    expect(context.description).toBe(complete.description);
    expect(context.location).toBe(complete.location);
    expect(context.registered_count).toBe(0);
    expect(context.profile.audience).toBe(complete.audience);
    expect(context.profile.lens.lens).toBe("hackathon");
    expect(await events.read.lensOf(event.id)).toBe("hackathon");
  });

  it("改了类型或面向人群，活动档案出新版本", async () => {
    const owner = await person("主办方");
    const event = await published(owner);
    await call(owner, "PATCH", `/events/${event.id}`, { title: "只改名字" });
    await call(owner, "PATCH", `/events/${event.id}`, { kind: "casual" });
    const versions = await db
      .select()
      .from(eventProfiles)
      .where(eq(eventProfiles.eventId, event.id));
    expect(versions.map((row) => row.version).sort()).toEqual([1, 2]);
    expect(await events.read.lensOf(event.id)).toBe("casual");
  });

  it("已发布的活动不能把必填项清空", async () => {
    const owner = await person("主办方");
    const event = await published(owner);
    const response = await call(owner, "PATCH", `/events/${event.id}`, { location: "" });
    expect(response.status).toBe(422);
  });

  it("公开接口不返回面向人群", async () => {
    const owner = await person("主办方");
    const event = await published(owner);
    const stranger = await person("路人");
    for (const viewer of [null, stranger, owner]) {
      const response = await call(viewer, "GET", `/invites/${event.code}`);
      expect(response.status).toBe(200);
      const raw = await response.text();
      expect(raw).not.toContain(complete.audience);
      expect(raw).not.toContain("audience");
      PublicEvent.parse(JSON.parse(raw));
    }
    // 邀请码不区分大小写
    expect((await call(null, "GET", `/invites/${event.code!.toLowerCase()}`)).status).toBe(200);
  });

  it("权限矩阵：只有主办方能看管理数据和修改活动", async () => {
    const owner = await person("主办方");
    const event = await published(owner);
    const member = await person("成员");
    expect((await call(member, "POST", `/invites/${event.code}/join`)).status).toBe(200);
    const stranger = await person("路人");

    const managed: [method: string, path: string, body?: unknown][] = [
      ["GET", `/events/${event.id}`],
      ["PATCH", `/events/${event.id}`, { title: "被改了" }],
      ["POST", `/events/${event.id}/publish`],
      ["POST", `/events/${event.id}/code`],
      ["GET", `/events/${event.id}/members`],
      ["PATCH", `/events/${event.id}/members/${member}`, { action: "remove" }],
      ["GET", `/events/${event.id}/context`],
    ];
    for (const [method, path, body] of managed) {
      expect((await call(null, method, path, body)).status, `游客 ${method} ${path}`).toBe(401);
      expect((await call(stranger, method, path, body)).status, `路人 ${method} ${path}`).toBe(404);
      expect((await call(member, method, path, body)).status, `成员 ${method} ${path}`).toBe(404);
    }
    expect((await call(owner, "GET", `/events/${event.id}`)).status).toBe(200);
  });

  it("写接口拒绝来自别的网站的请求", async () => {
    const owner = await person("主办方");
    const response = await app.request(`${origin}/api/events`, {
      method: "POST",
      headers: {
        Origin: "https://evil.test",
        "Content-Type": "application/json",
        "X-Test-User": owner,
      },
      body: "{}",
    });
    expect(response.status).toBe(403);
  });

  it("允许当前页面通过反向代理使用的站点别名提交", async () => {
    const owner = await person("主办方");
    const aliasOrigin = "https://39.106.114.152";
    const response = await app.request("http://api.internal/api/events", {
      method: "POST",
      headers: {
        Origin: aliasOrigin,
        "X-Forwarded-Proto": "https",
        "X-Forwarded-Host": "39.106.114.152",
        "Content-Type": "application/json",
        "X-Test-User": owner,
      },
      body: JSON.stringify(complete),
    });
    expect(response.status).toBe(201);
  });

  it("草稿活动没有公开页面", async () => {
    expect((await call(null, "GET", "/invites/ABCDEF")).status).toBe(404);
    expect((await call(null, "GET", "/invites/not-a-code")).status).toBe(404);
  });

  it("凭码加入后出现在双方的列表里，重复点击不重复加入", async () => {
    const owner = await person("主办方");
    const event = await published(owner);
    const member = await person("成员");
    for (let i = 0; i < 2; i++) {
      const response = await call(member, "POST", `/invites/${event.code}/join`);
      expect(await response.json()).toEqual({ state: "active" });
    }
    const joined = MyEvents.parse(await (await call(member, "GET", "/events")).json());
    expect(joined.joined).toMatchObject([{ id: event.id, state: "active", member_count: 1 }]);
    expect(joined.organized).toEqual([]);
    const organized = MyEvents.parse(await (await call(owner, "GET", "/events")).json());
    expect(organized.organized.map((item) => item.id)).toContain(event.id);
    expect(await events.read.isMember(event.id, member)).toBe(true);
    const messages = await db.select().from(outbox).where(eq(outbox.key, event.id));
    expectEnrollmentEvents(messages, event.id, member);
  });

  it("需要审批时先待定，通过后才算成员", async () => {
    const owner = await person("主办方");
    const event = await published(owner, { ...complete, join_policy: "approval" });
    const applicant = await person("申请人");
    const response = await call(applicant, "POST", `/invites/${event.code}/join`);
    expect(await response.json()).toEqual({ state: "pending" });
    expect(await events.read.isMember(event.id, applicant)).toBe(false);
    const list: unknown = await (await call(owner, "GET", `/events/${event.id}/members`)).json();
    expect((list as { items: unknown }).items).toMatchObject([
      { role: "organizer" },
      { user_id: applicant, display_name: "申请人", state: "pending" },
    ]);
    const approve = await call(owner, "PATCH", `/events/${event.id}/members/${applicant}`, {
      action: "approve",
    });
    expect(approve.status).toBe(204);
    expect(await events.read.isMember(event.id, applicant)).toBe(true);
  });

  it("被移出的人拿着邀请码不能再加入，换码也不行；主办方可以放回来", async () => {
    const owner = await person("主办方");
    const event = await published(owner);
    const member = await person("成员");
    await call(member, "POST", `/invites/${event.code}/join`);
    const path = `/events/${event.id}/members/${member}`;
    expect((await call(owner, "PATCH", path, { action: "remove" })).status).toBe(204);
    expect((await call(member, "POST", `/invites/${event.code}/join`)).status).toBe(403);
    const reset = OwnedEvent.parse(
      await (await call(owner, "POST", `/events/${event.id}/code`)).json(),
    );
    expect((await call(member, "POST", `/invites/${reset.code}/join`)).status).toBe(403);
    expect((await call(owner, "PATCH", path, { action: "approve" })).status).toBe(204);
    expect(await events.read.isMember(event.id, member)).toBe(true);
  });

  it("换邀请码后旧码失效", async () => {
    const owner = await person("主办方");
    const event = await published(owner);
    const reset = OwnedEvent.parse(
      await (await call(owner, "POST", `/events/${event.id}/code`)).json(),
    );
    expect(reset.code).not.toBe(event.code);
    expect((await call(null, "GET", `/invites/${event.code}`)).status).toBe(404);
  });

  it("自己退出的人可以再加入", async () => {
    const owner = await person("主办方");
    const event = await published(owner);
    const member = await person("成员");
    await call(member, "POST", `/invites/${event.code}/join`);
    expect((await call(member, "POST", `/events/${event.id}/leave`)).status).toBe(204);
    expect(await events.read.isMember(event.id, member)).toBe(false);
    const again = await call(member, "POST", `/invites/${event.code}/join`);
    expect(await again.json()).toEqual({ state: "active" });
    expect((await call(owner, "POST", `/events/${event.id}/leave`)).status).toBe(409);
  });

  it("名额满了不能再加入", async () => {
    const owner = await person("主办方");
    const event = await published(owner, { ...complete, capacity: 1 });
    const first = await person("第一个");
    const second = await person("第二个");
    expect((await call(first, "POST", `/invites/${event.code}/join`)).status).toBe(200);
    expect((await call(second, "POST", `/invites/${event.code}/join`)).status).toBe(409);
    const view = PublicEvent.parse(
      await (await call(null, "GET", `/invites/${event.code}`)).json(),
    );
    expect(view.full).toBe(true);
  });

  it("AI 起草：联系方式不进模型，编出来的事实被丢掉，次数有限", async () => {
    const owner = await person("主办方");
    const idea = "办一场硬件黑客松，联系我 13800000000";
    const response = await call(owner, "POST", "/events/ai-draft", { idea });
    expect(response.status).toBe(200);
    const draft = (await response.json()) as Record<string, unknown>;
    expect(draft.keywords).toHaveLength(4);
    expect(draft).not.toHaveProperty("location");
    expect(sentToModel).toContain("硬件黑客松");
    expect(sentToModel).not.toContain("13800000000");
    expect((await call(null, "POST", "/events/ai-draft", { idea })).status).toBe(401);
    for (let i = 0; i < 9; i++) await call(owner, "POST", "/events/ai-draft", { idea });
    expect((await call(owner, "POST", "/events/ai-draft", { idea })).status).toBe(429);
  });

  it("结束了的活动不能报名", async () => {
    const owner = await person("主办方");
    const event = await published(owner, {
      ...complete,
      starts_at: "2026-11-01T09:00:00+08:00",
      ends_at: "2026-11-02T18:00:00+08:00",
    });
    const late = await person("迟到的人");
    expect((await call(late, "POST", `/invites/${event.code}/join`)).status).toBe(410);
  });

  async function rosterScenario() {
    const owner = await person("名单主办方");
    const event = await published(owner);
    const sharing = await person("公开成员");
    const local = await person("仅同场成员");
    const waiting = await person("还在审批的人");
    const stranger = await person("路人");
    for (const id of [sharing, local]) {
      expect((await call(id, "POST", `/invites/${event.code}/join`)).status).toBe(200);
    }
    await call(owner, "PATCH", `/events/${event.id}`, { join_policy: "approval" });
    await call(waiting, "POST", `/invites/${event.code}/join`);

    async function people(viewer: string | null) {
      const response = await call(viewer, "GET", `/invites/${event.code}/people`);
      expect(response.status).toBe(200);
      return EventPeople.parse(await response.json());
    }
    return { owner, event, sharing, local, waiting, stranger, people };
  }
  const names = (list: EventPeople) => list.items.map((item) => item.display_name).sort();

  it("参加者名单：同场和主办方按实际入场显示，待审者不能读取", async () => {
    const { owner, event, sharing, waiting, stranger, people } = await rosterScenario();
    // 默认只给已入场的人看；审批中的人、路人、未登录的人只知道人数
    const inside = await people(sharing);
    expect(inside.visibility).toBe("members");
    expect(names(inside)).toEqual(["名单主办方", "公开成员", "仅同场成员"].sort());
    expect(inside.items.every((item) => item.has_profile === false)).toBe(true);
    expect(inside.total).toBe(2);
    const managed = await call(owner, "GET", `/events/${event.id}/members`);
    expect(managed.status).toBe(200);
    const managedItems = (await managed.json()) as { items: Array<{ has_profile: boolean }> };
    expect(managedItems.items.every((item) => !item.has_profile)).toBe(true);
    await publishProfile(db, sharing);
    expect(
      (await people(sharing)).items.find((item) => item.display_name === "公开成员")?.has_profile,
    ).toBe(true);
    for (const viewer of [waiting, stranger, null]) {
      const outside = await people(viewer);
      expect(outside).toMatchObject({ visible: false, total: 2, items: [] });
    }
    // 只给主办方看
    await call(owner, "PATCH", `/events/${event.id}`, { people_visibility: "organizer" });
    expect((await people(sharing)).visible).toBe(false);
    expect(names(await people(owner))).toEqual(["名单主办方", "公开成员", "仅同场成员"].sort());
  });

  it("场外名单批量核实授权，服务暂时不可用时不暴露姓名", async () => {
    const { owner, event, sharing, local } = await rosterScenario();
    await publishProfile(db, sharing, true);
    await call(owner, "PATCH", `/events/${event.id}`, { people_visibility: "public" });
    if (!event.code) throw new Error("已发布活动应有邀请码");
    const batches: string[][] = [];
    const limited = createEventModule(db, async () => null, origin, {
      clock: () => now,
      publications: {
        publishedUserIds: async ({ ids }) => {
          batches.push(ids);
          throw new Error("模拟画像服务中断");
        },
      },
    });
    const outside = await limited.service.people(event.code, null);
    expect(outside.items).toEqual([]);
    expect(batches).toHaveLength(1);
    expect(batches[0]?.sort()).toEqual([owner, sharing, local].sort());
    const inside = await limited.service.people(event.code, local);
    expect(inside.items).toHaveLength(3);
    expect(inside.items.every((item) => !item.has_profile)).toBe(true);
  });

  it("场外名单同时要求活动设为公开、本人已公开发布，撤回后去掉记录", async () => {
    const { owner, event, sharing, local, people } = await rosterScenario();
    await publishProfile(db, sharing, true);
    await publishProfile(db, local);
    await call(owner, "PATCH", `/events/${event.id}`, { people_visibility: "public" });
    expect(names(await people(null))).toEqual(["公开成员"]);
    expect(names(await people(local))).toContain("仅同场成员");
    const publicPage = PublicEvent.parse(
      await (await call(null, "GET", `/invites/${event.code}`)).json(),
    );
    expect(publicPage.people_visibility).toBe("public");
    // 只有公开字段
    const raw = JSON.stringify(
      await (await call(null, "GET", `/invites/${event.code}/people`)).json(),
    );
    expect(raw).not.toMatch(/age_band|user_id|phone|email|wechat/);
    await withdrawProfile(db, sharing);
    expect(names(await people(null))).toEqual([]);
    // 只有主办方能改可见范围
    expect(
      (await call(sharing, "PATCH", `/events/${event.id}`, { people_visibility: "organizer" }))
        .status,
    ).toBe(404);
  });

  it("主办方的更多选项：暂停报名、报名截止、公告、复制、提前结束、删草稿", async () => {
    const owner = await person("选项主办方");
    const guest = await person("想报名的人");
    const late = await person("来晚了的人");
    const event = await published(owner, {
      ...complete,
      starts_at: "2026-12-10T09:00:00+08:00",
      ends_at: "2026-12-30T18:00:00+08:00",
    });
    const code = event.code!;
    expect(event).toMatchObject({
      registration_paused: false,
      join_deadline: null,
      announcement: "",
    });

    // 暂停报名：新的人进不来，公开页显示 paused
    const paused = await call(owner, "PATCH", `/events/${event.id}`, {
      registration_paused: true,
      announcement: "场地临时调整，细节见群",
    });
    expect(OwnedEvent.parse(await paused.json())).toMatchObject({
      registration_paused: true,
      announcement: "场地临时调整，细节见群",
    });
    const view = PublicEvent.parse(await (await call(null, "GET", `/invites/${code}`)).json());
    expect(view).toMatchObject({ registration: "paused", announcement: "场地临时调整，细节见群" });
    const refused = await call(guest, "POST", `/invites/${code}/join`);
    expect(refused.status).toBe(409);

    // 恢复后可以报名；设了已经过去的截止时间就关了
    await call(owner, "PATCH", `/events/${event.id}`, { registration_paused: false });
    expect((await call(guest, "POST", `/invites/${code}/join`)).status).toBe(200);
    await call(owner, "PATCH", `/events/${event.id}`, { join_deadline: "2026-12-10T00:00:00Z" });
    expect(
      PublicEvent.parse(await (await call(null, "GET", `/invites/${code}`)).json()).registration,
    ).toBe("closed");
    expect((await call(late, "POST", `/invites/${code}/join`)).status).toBe(409);
    // null 清掉截止时间
    const cleared = OwnedEvent.parse(
      await (await call(owner, "PATCH", `/events/${event.id}`, { join_deadline: null })).json(),
    );
    expect(cleared.join_deadline).toBeNull();

    // 只有主办方能改选项
    expect(
      (await call(guest, "PATCH", `/events/${event.id}`, { announcement: "我来改" })).status,
    ).toBe(404);

    // 复制：成草稿，没有邀请码、没有日期，主办方是自己
    const copy = OwnedEvent.parse(
      await (await call(owner, "POST", `/events/${event.id}/duplicate`)).json(),
    );
    expect(copy).toMatchObject({ status: "draft", code: null, member_count: 0 });
    expect(copy.info.title).toContain("（复制）");
    expect(copy.info.starts_at).toBeNull();
    expect((await call(guest, "POST", `/events/${event.id}/duplicate`)).status).toBe(404);

    // 提前结束：已经开始的才行，结束后活动主页显示结束，报名关闭
    const ended = OwnedEvent.parse(
      await (await call(owner, "POST", `/events/${event.id}/end`)).json(),
    );
    expect(Date.parse(ended.info.ends_at!)).toBe(now.getTime());
    expect((await call(owner, "POST", `/events/${event.id}/end`)).status).toBe(409);
    const future = await published(owner);
    expect((await call(owner, "POST", `/events/${future.id}/end`)).status).toBe(409);

    // 删除：草稿可以，已发布不行
    expect((await call(owner, "DELETE", `/events/${copy.id}`)).status).toBe(204);
    expect((await call(owner, "GET", `/events/${copy.id}`)).status).toBe(404);
    expect((await call(owner, "DELETE", `/events/${event.id}`)).status).toBe(409);
    expect((await call(guest, "DELETE", `/events/${event.id}`)).status).toBe(404);
  });
});
