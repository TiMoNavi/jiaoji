import { outbox } from "@jiaoji/db";
import { eventProfiles, events } from "@jiaoji/event/db";
import {
  EventContext,
  InviteCode,
  NotificationRequest,
  OwnedEvent,
  PublicEvent,
} from "@jiaoji/schema";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { complete, now, origin, useEventFixture } from "./support/event-fixture";

const { server, call, person, create, published } = useEventFixture();

it("草稿可以只填一部分，缺必填项时不能发布", async () => {
  const owner = await person("主办方");
  const draft = await create(owner, { title: "还没想好" });
  expect(draft).toMatchObject({ status: "draft", code: null });
  const response = await call(owner, "POST", `/events/${draft.id}/publish`);
  expect(response.status).toBe(422);
  expect(await response.json()).toMatchObject({
    error: { details: { missing: ["开始时间", "结束时间", "地点"] } },
  });
});

it("背景图仅主办方可上传，公开海报可读，替换和移除会清理旧图片", async () => {
  const owner = await person("海报主办方");
  const guest = await person("访客");
  const event = await published(owner);
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0x01]);
  const upload = (actor: string) =>
    server().app.request(`${origin}/api/events/${event.id}/poster`, {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "image/jpeg", "X-Test-User": actor },
      body: jpeg,
    });
  expect((await upload(guest)).status).toBe(404);
  const changed = await upload(owner);
  expect(changed.status).toBe(200);
  const owned = OwnedEvent.parse(await changed.json());
  expect(owned.settings.poster_id).toBeTruthy();
  const publicPage = PublicEvent.parse(
    await (await server().app.request(`${origin}/api/invites/${event.code}`)).json(),
  );
  expect(publicPage.settings.poster_id).toBe(owned.settings.poster_id);
  const publicImage = await server().app.request(
    `${origin}/api/invites/${event.code}/poster/${owned.settings.poster_id}`,
  );
  expect(publicImage.status).toBe(200);
  expect(publicImage.headers.get("Content-Type")).toBe("image/jpeg");
  expect(new Uint8Array(await publicImage.arrayBuffer())).toEqual(jpeg);
  const oldKeys = server().objects.keys();
  expect(oldKeys).toHaveLength(1);
  expect((await call(owner, "DELETE", `/events/${event.id}/poster`)).status).toBe(200);
  expect(server().objects.keys()).toEqual([]);
  const old = await call(owner, "GET", `/events/${event.id}/poster/${owned.settings.poster_id}`);
  expect(old.status).toBe(404);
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
  const context = EventContext.parse(await server().events.read.context(event.id));
  expect(context.description).toBe(complete.description);
  expect(context.location).toBe(complete.location);
  expect(context.registered_count).toBe(0);
  expect(context.profile.audience).toBe(complete.audience);
  expect(context.profile.lens.lens).toBe("hackathon");
  expect(await server().events.read.lensOf(event.id)).toBe("hackathon");
});

it("改了类型或面向人群，活动档案出新版本", async () => {
  const owner = await person("主办方");
  const event = await published(owner);
  await call(owner, "PATCH", `/events/${event.id}`, { title: "只改名字" });
  await call(owner, "PATCH", `/events/${event.id}`, { kind: "casual" });
  const versions = await server()
    .db.select()
    .from(eventProfiles)
    .where(eq(eventProfiles.eventId, event.id));
  expect(versions.map((row) => row.version).sort()).toEqual([1, 2]);
  expect(await server().events.read.lensOf(event.id)).toBe("casual");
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
  const response = await server().app.request(`${origin}/api/events`, {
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
  const response = await server().app.request("http://api.internal/api/events", {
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

it("AI 起草：联系方式不进模型，编出来的事实被丢掉，次数有限", async () => {
  const owner = await person("主办方");
  const idea = "办一场硬件黑客松，联系我 13800000000";
  const response = await call(owner, "POST", "/events/ai-draft", { idea });
  expect(response.status).toBe(200);
  const draft = (await response.json()) as Record<string, unknown>;
  expect(draft).toHaveProperty("fill.title");
  expect(draft).not.toHaveProperty("location");
  expect(draft).not.toHaveProperty("fill.location");
  expect(JSON.stringify(draft)).not.toContain("模型编的地点");
  expect(server().modelRequest()).toContain("硬件黑客松");
  expect(server().modelRequest()).not.toContain("13800000000");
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

async function pauseRegistration() {
  const owner = await person("选项主办方");
  const guest = await person("想报名的人");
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
    announcement_public: true,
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
  return { owner, guest, event, code };
}

async function announcementAudience() {
  const owner = await person("手作主办方");
  const active = await person("已入场的人");
  const waiting = await person("排候补的人");
  const pending = await person("待审核的人");
  const event = await published(owner, { ...complete, capacity: 1, join_policy: "approval" });
  const path = `/events/${event.id}`;
  const invite = `/invites/${event.code}`;
  for (const id of [active, waiting, pending]) {
    const join = await call(id, "POST", invite + "/join");
    expect(await join.json()).toEqual({ state: "pending" });
    if (id === pending) continue;
    const approved = await call(owner, "PATCH", `${path}/members/${id}`, { action: "approve" });
    expect(approved.status).toBe(204);
  }
  const queued = async () => {
    const rows = await server().db.select().from(outbox).where(eq(outbox.key, event.id));
    return rows
      .filter((row) => row.topic === "notification.requested")
      .map((row) => NotificationRequest.parse(row.payload))
      .filter((notice) => notice.kind === "announcement");
  };
  return { owner, active, waiting, pending, path, invite, queued };
}

it("仅给已入场的人排一条公告，单独授权或撤回邀请页展示不再发，旧请求不能重新公开", async () => {
  const { owner, active, waiting, pending, path, invite, queued } = await announcementAudience();
  const announcement = "签名册在西侧圆桌";
  const edit = (id: string, announcement_public: boolean, announcement_revision: number) =>
    call(id, "PATCH", path, { announcement, announcement_public, announcement_revision });
  const sent = await call(owner, "PATCH", path, { announcement, announcement_revision: 0 });
  expect(sent.status).toBe(200);
  expect(OwnedEvent.parse(await sent.json())).toMatchObject({
    member_count: 1,
    pending_count: 1,
    waitlisted_count: 1,
    announcement_recipient_count: 1,
    announcement_public: false,
    announcement_revision: 1,
  });
  for (const id of [active, waiting, pending]) {
    expect((await edit(id, true, 1)).status).toBe(404);
    const page = await call(id, "GET", invite);
    expect(page.status).toBe(200);
    expect(await page.text()).not.toContain(announcement);
  }
  expect((await edit(owner, true, 1)).status).toBe(200);
  const visible = await call(null, "GET", invite);
  expect(PublicEvent.parse(await visible.json()).announcement).toBe(announcement);
  expect((await edit(owner, false, 2)).status).toBe(200);
  expect((await edit(owner, true, 1)).status).toBe(409);
  const withdrawn = await call(null, "GET", invite);
  expect(PublicEvent.parse(await withdrawn.json()).announcement).toBe("");
  expect(await queued()).toMatchObject([{ version: 1, recipient_ids: [active] }]);
});

it("历史已发布公告继续公开，改正文后默认只在站内显示", async () => {
  const owner = await person("展台主办方");
  const visitor = await person("展台访客");
  const event = await published(owner);
  const previous = "公开集合点在展台前";
  await server()
    .db.update(events)
    .set({ announcement: previous, announcementRevision: 7 })
    .where(eq(events.id, event.id));
  const path = `/events/${event.id}`;
  const invite = `/invites/${event.code}`;
  const paused = await call(owner, "PATCH", path, { registration_paused: true });
  expect(OwnedEvent.parse(await paused.json())).toMatchObject({
    announcement_revision: 7,
    announcement_public: true,
  });
  const page = await call(null, "GET", invite);
  expect(PublicEvent.parse(await page.json()).announcement).toBe(previous);
  const announcement = "现场签到改到后门";
  const edit = await call(owner, "PATCH", path, { announcement, announcement_revision: 7 });
  expect(OwnedEvent.parse(await edit.json())).toMatchObject({
    announcement,
    announcement_revision: 8,
    announcement_public: false,
  });
  for (const viewer of [null, visitor, owner]) {
    const response = await call(viewer, "GET", invite);
    expect(response.status).toBe(200);
    const raw = await response.json();
    expect(PublicEvent.parse(raw).announcement).toBe("");
    expect(JSON.stringify(raw)).not.toContain(announcement);
    expect(raw).not.toHaveProperty("announcement_revision");
    expect(raw).not.toHaveProperty("announcement_public");
    expect(raw).not.toHaveProperty("announcement_recipient_count");
    expect(raw).not.toHaveProperty("settings.announcement_public");
  }
});

async function reopenRegistration() {
  const { owner, guest, event, code } = await pauseRegistration();
  const late = await person("来晚了的人");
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
  return { owner, guest, event };
}

it("主办方的更多选项：暂停报名、报名截止、公告、复制、提前结束、删草稿", async () => {
  const { owner, guest, event } = await reopenRegistration();
  // 复制：成草稿，没有邀请码、没有日期，主办方是自己
  const duplicated = await call(owner, "POST", `/events/${event.id}/duplicate`);
  expect(duplicated.status).toBe(201);
  const copy = OwnedEvent.parse(await duplicated.json());
  expect(copy).toMatchObject({ status: "draft", code: null, member_count: 0, is_owner: true });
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
