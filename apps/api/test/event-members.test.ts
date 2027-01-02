import { outbox } from "@jiaoji/db";
import { EventPeople, MyEvents, OwnedEvent, PublicEvent } from "@jiaoji/schema";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { expectEnrollmentEvents } from "./support/entry-updates";
import { complete, now, origin, useEventFixture } from "./support/event-fixture";
import { createEventModule } from "./support/local/events";
import { publishProfile, withdrawProfile } from "./support/local/publication";

const { server, call, person, published } = useEventFixture();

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
  expect(await server().events.read.isMember(event.id, member)).toBe(true);
  const messages = await server().db.select().from(outbox).where(eq(outbox.key, event.id));
  expectEnrollmentEvents(messages, event.id, member);
});

it("需要审批时先待定，通过后才算成员", async () => {
  const owner = await person("主办方");
  const event = await published(owner, { ...complete, join_policy: "approval" });
  const applicant = await person("申请人");
  const response = await call(applicant, "POST", `/invites/${event.code}/join`);
  expect(await response.json()).toEqual({ state: "pending" });
  expect(await server().events.read.isMember(event.id, applicant)).toBe(false);
  const list: unknown = await (await call(owner, "GET", `/events/${event.id}/members`)).json();
  expect((list as { items: unknown }).items).toMatchObject([
    { role: "organizer" },
    { user_id: applicant, display_name: "申请人", state: "pending" },
  ]);
  const approve = await call(owner, "PATCH", `/events/${event.id}/members/${applicant}`, {
    action: "approve",
  });
  expect(approve.status).toBe(204);
  expect(await server().events.read.isMember(event.id, applicant)).toBe(true);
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
  expect(await server().events.read.isMember(event.id, member)).toBe(true);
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
  expect(await server().events.read.isMember(event.id, member)).toBe(false);
  const again = await call(member, "POST", `/invites/${event.code}/join`);
  expect(await again.json()).toEqual({ state: "active" });
  expect((await call(owner, "POST", `/events/${event.id}/leave`)).status).toBe(409);
});

it("关闭候补时名额满了不能再加入", async () => {
  const owner = await person("主办方");
  const event = await published(owner, { ...complete, capacity: 1, waitlist_enabled: false });
  const first = await person("第一个");
  const second = await person("第二个");
  expect((await call(first, "POST", `/invites/${event.code}/join`)).status).toBe(200);
  expect((await call(second, "POST", `/invites/${event.code}/join`)).status).toBe(409);
  const view = PublicEvent.parse(await (await call(null, "GET", `/invites/${event.code}`)).json());
  expect(view.full).toBe(true);
});

it("设置人数时默认给后来者排候补，满员时保留邀请链接但不给入场权限", async () => {
  const owner = await person("主办方");
  const event = await published(owner, { ...complete, capacity: 1 });
  const first = await person("第一位报名者");
  const second = await person("第二位报名者");
  const invitation = `/invites/${event.code}`;
  const join = (actor: string) => call(actor, "POST", invitation + "/join");
  expect(await (await join(first)).json()).toEqual({ state: "active" });
  expect(await (await join(second)).json()).toEqual({ state: "waitlisted" });
  const view = PublicEvent.parse(await (await call(second, "GET", invitation)).json());
  expect(view).toMatchObject({ full: true, viewer: { state: "waitlisted", event_id: null } });
  expect(await server().events.read.isMember(event.id, second)).toBe(false);
  expect((await call(first, "POST", `/events/${event.id}/leave`)).status).toBe(204);
  expect(await (await join(second)).json()).toEqual({ state: "active" });
  expect(await server().events.read.isMember(event.id, second)).toBe(true);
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
  await publishProfile(server().db, sharing);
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
  await publishProfile(server().db, sharing, true);
  await call(owner, "PATCH", `/events/${event.id}`, { people_visibility: "public" });
  if (!event.code) throw new Error("已发布活动应有邀请码");
  const batches: string[][] = [];
  const limited = createEventModule(server().db, async () => null, origin, {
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

it("核对画像时撤权、换次入场或取消活动，交付前按真实报名记录拦截，创建者仍能读取", async () => {
  const owner = await person("纸桥主办");
  const admin = await person("灰桨");
  const { id, code } = await published(owner);
  if (!code) throw new Error("已发布活动应有邀请码");
  const {
    db,
    events: { service },
  } = server();
  await service.join(admin, code);
  const assign = () => service.setDuties(owner, id, admin, ["admin"]);
  await assign();
  let duringLookup: () => Promise<unknown> = () => service.setDuties(owner, id, admin, []);
  const directory = createEventModule(db, async () => null, origin, {
    clock: () => now,
    publications: {
      async publishedUserIds({ ids }) {
        await duringLookup();
        return { ids, public_ids: ids };
      },
    },
  }).service;
  const denied = { code: "not_found" };
  await expect(directory.members(admin, id)).rejects.toMatchObject(denied);
  duringLookup = async () => {
    await service.leave(admin, id);
    await service.join(admin, code);
  };
  await expect(directory.people(code, admin)).rejects.toMatchObject(denied);
  await assign();
  duringLookup = () => service.cancel(owner, id, { confirm: true });
  await expect(directory.members(admin, id)).rejects.toMatchObject(denied);
  await expect(service.members(admin, id)).rejects.toMatchObject(denied);
  expect(await service.members(owner, id)).toContainEqual(
    expect.objectContaining({ user_id: admin }),
  );
});

it("场外名单同时要求活动设为公开、本人已公开发布，撤回后去掉记录", async () => {
  const { owner, event, sharing, local, people } = await rosterScenario();
  await publishProfile(server().db, sharing, true);
  await publishProfile(server().db, local);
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
  await withdrawProfile(server().db, sharing);
  expect(names(await people(null))).toEqual([]);
  // 只有主办方能改可见范围
  expect(
    (await call(sharing, "PATCH", `/events/${event.id}`, { people_visibility: "organizer" }))
      .status,
  ).toBe(404);
});
