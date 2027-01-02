import { randomUUID } from "node:crypto";
import { outbox, type Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { ProfileContactSection, type ContactSection, type ContactCodeKind } from "@jiaoji/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { contactAccessLog, contactGrants } from "../src/db";
import { expireIntroductions } from "../src/retention";
import { campus } from "./fixtures/campus";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(() => memory?.pg.close());

const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const base64 = bytes.toString("base64");

function receipt(panel: ContactSection, kind: ContactCodeKind = "wechat") {
  const found = panel.items.find((item) => item.kind === kind);
  if (!found || !("ticket" in found)) throw new Error("没有获准的二维码");
  return found.ticket;
}

function room(options: Parameters<typeof campus>[1] = {}) {
  const clock = new Date("2035-09-01T08:01:59.999Z");
  const group = campus(db, { clock: () => clock, ...options });
  const { api, alice, bob, handles, event, call } = group;
  handles.set(bob, "paper-bridge");
  handles.set(alice, "paper-fox");
  const reader = { owner_id: bob, viewer_id: alice, pub_no: 4, handle: "paper-bridge" };
  const reverse = { owner_id: alice, viewer_id: bob, pub_no: 5, handle: "paper-fox" };
  const byId = { owner_id: bob, viewer_id: alice, pub_no: 4, event_id: event };
  const section = async (input: Parameters<typeof api.contactSection>[0] = reader) => {
    const { revision, ...result } = await api.contactSection(input);
    if (input.viewer_id) expect(revision).toBeTruthy();
    ProfileContactSection.parse({ ...result, pub_no: input.pub_no });
    return result;
  };
  const image = async (
    ticket: string,
    input: Parameters<typeof api.contactSection>[0] & { viewer_id: string } = reader,
    kind: ContactCodeKind = "wechat",
  ) => {
    const result = await api.contactImage({ ...input, ticket, kind });
    expect(result.revision).toBeTruthy();
    return { base64: result.base64 };
  };
  const disconnect = (id: string, user = alice) => call(user, "friends/" + id, "DELETE");
  const notices = () => db.select().from(outbox).where(eq(outbox.key, event));
  return { ...group, clock, reader, reverse, byId, section, image, disconnect, notices };
}

type Room = ReturnType<typeof room>;

async function contactDetails({ book, alice, bob }: Room) {
  for (const owner of [alice, bob]) {
    await book.saveQr(owner, "wechat", bytes, "connected");
    await book.saveQr(owner, "social", bytes);
    await book.add(owner, {
      kind: "email",
      audience: "connected",
      value: "friend@example.test",
      label: "社团",
    });
    await book.add(owner, {
      kind: "phone",
      audience: "owner",
      value: "13000000000",
      label: "个人",
    });
  }
}

const locked = [{ kind: "wechat" }, { kind: "email" }];

it("匿名只有种类，不同场无申请编号，未同意、已发送和已收到都不给标签、文字和图片凭据", async () => {
  const group = room();
  const { reader, reverse, section, alice, bob, event, submit, people, api } = group;
  await contactDetails(group);
  const outsider = randomUUID();
  people.set(outsider, "active");
  expect(await section({ ...reader, viewer_id: null })).toEqual({ state: "guest", items: locked });
  expect(await section({ ...reader, viewer_id: outsider })).toEqual({
    state: "different",
    viewer_id: outsider,
    items: locked,
  });
  const pending = { viewer_id: alice, peer_id: bob, event_id: event, items: locked };
  expect(await section()).toEqual({ ...pending, state: "available" });
  const grant_id = await submit();
  expect(await section()).toEqual({ ...pending, state: "outgoing", grant_id, supplemented: false });
  expect(await section(reverse)).toEqual({
    state: "incoming",
    viewer_id: bob,
    peer_id: alice,
    event_id: event,
    grant_id,
    supplemented: false,
    items: locked,
  });
  expect(await api.visibleTo({ viewer_id: alice, owner_id: bob, same_event: true })).toEqual({
    items: [],
  });
  expect(await db.select().from(contactAccessLog).where(eq(contactAccessLog.ownerId, bob))).toEqual(
    [],
  );
});

it("补句后两端联系栏同一轮显示已补充，收件箱可核对申请原文和补句，旧复核值失效", async () => {
  const { reader, reverse, section, alice, bob, event, submit, api, call, inbox } = room();
  const grant_id = await submit();
  const before = await api.contactSection(reverse);
  expect(before).toMatchObject({ state: "incoming", supplemented: false });
  const message = "想再请教桥面的厚度。";
  const result = await call(alice, "requests/" + grant_id, "PATCH", { action: "append", message });
  expect(result.status).toBe(200);
  const shared = { grant_id, event_id: event, supplemented: true };
  expect(await section(reader)).toMatchObject({ ...shared, state: "outgoing" });
  expect(await section(reverse)).toMatchObject({ ...shared, state: "incoming" });
  expect(await inbox(bob)).toMatchObject({
    incoming: [
      {
        id: grant_id,
        event_id: event,
        supplemented: true,
        message: expect.stringContaining("\n" + message),
      },
    ],
  });
  const check = {
    viewer_id: bob,
    owner_id: alice,
    handle: reverse.handle,
    revision: before.revision!,
  };
  expect(await api.confirmRead(check)).toEqual({ valid: false });
});

it("跳过后主页、列表、发件和重试完全相同，补句不恢复来信、通知或推荐资格", async () => {
  const { alice, bob, call, submit, inbox, section, decide, api, notices, event, reverse } = room();
  const grant_id = await submit();
  const list = async () => (await call(alice, "requests?event_id=" + event, "GET")).json();
  const sent = () => Promise.all([inbox(alice), section(), list()]);
  const before = await sent();
  await decide(grant_id, bob, "ignored");
  expect(await sent()).toEqual(before);
  expect(await section(reverse)).toMatchObject({ state: "available" });
  const patch = (body: object) => call(alice, "requests/" + grant_id, "PATCH", body);
  const extra = { action: "append", message: "下周方便吗？" };
  expect(await (await patch(extra)).json()).toEqual({ id: grant_id, status: "pending" });
  expect((await patch(extra)).status).toBe(409);
  expect(await section()).toMatchObject({ state: "outgoing", supplemented: true });
  expect(await api.pending({ user_id: bob, event_id: event })).toEqual({ count: 0 });
  expect(await api.incomingSource({ user_id: bob, event_id: event, grant_id })).toEqual({
    sender_id: null,
  });
  expect(await db.select().from(contactGrants).where(eq(contactGrants.id, grant_id))).toMatchObject(
    [{ status: "ignored", supplemented: true }],
  );
  expect((await patch({ action: "withdraw" })).status).toBe(200);
  expect(await section()).toMatchObject({ state: "available" });
  expect(await notices()).toHaveLength(1);
});

async function approvedTickets({ reader, reverse, section, image }: Room, id: string) {
  return Promise.all(
    [reader, reverse].map(async (input) => {
      const panel = await section(input);
      expect(panel).toMatchObject({
        state: "friend",
        grant_id: id,
        items: [{ kind: "wechat" }, { kind: "email", label: "社团", value: "friend@example.test" }],
      });
      const ticket = receipt(panel);
      expect(await image(ticket, input)).toEqual({ base64 });
      return { input, ticket };
    }),
  );
}

async function lockedAgain(group: Room, tickets: Awaited<ReturnType<typeof approvedTickets>>) {
  const { section, inbox, api, image } = group;
  for (const { input, ticket } of tickets) {
    expect(await section(input)).toMatchObject({ state: "available", items: locked });
    expect(await inbox(input.viewer_id)).toMatchObject({
      contacts: [],
      incoming: [],
      outgoing: [],
    });
    const summary = await api.visibleTo({
      viewer_id: input.viewer_id,
      owner_id: input.owner_id,
      same_event: true,
    });
    expect(summary).toEqual({ items: [] });
    await expect(image(ticket, input)).rejects.toThrow();
  }
}

it.each(["alice", "bob"] as const)(
  "任一方解除，立即锁住双方、旧回执与旧图片，再加后旧图地址仍失效 · %s",
  async (side) => {
    const group = room({ withdrawResendLimit: 0, dailyRequestLimit: 2 });
    const {
      alice,
      bob,
      charlie,
      submit,
      decide,
      disconnect,
      section,
      api,
      notices,
      image,
      event,
      send,
    } = group;
    await contactDetails(group);
    const id = await submit();
    expect((await disconnect(id)).status).toBe(404);
    await decide(id, bob);
    expect((await disconnect(id, charlie)).status).toBe(404);
    const tickets = await approvedTickets(group, id);
    expect((await disconnect(id, group[side])).status).toBe(204);
    expect(await notices()).toHaveLength(2);
    await lockedAgain(group, tickets);
    expect(await api.introductions({ event_id: event })).toEqual({ sent: 1, accepted: 1 });
    const next = await submit();
    await decide(next, bob);
    expect((await disconnect(id)).status).toBe(404);
    for (const { input, ticket } of tickets) await expect(image(ticket, input)).rejects.toThrow();
    expect(await image(receipt(await section()))).toEqual({ base64 });
    await disconnect(next);
    expect((await send(alice, bob, event)).status).toBe(429);
  },
);

it("旧图、旧客户端替换及两项受众各自受保护，旧设置不能重开后来上传的图片", async () => {
  const { reader, alice, bob, section, api, image, submit, decide } = room();
  const upload = { user_id: bob, kind: "wechat" as const, base64 };
  await api.saveQr(upload);
  await api.saveQr({ ...upload, kind: "social", audience: "owner" });
  await decide(await submit(), bob);
  expect((await section()).items).toEqual([]);
  const own = await section({ ...reader, viewer_id: bob });
  expect(own.state).toBe("self");
  expect(own.items).toHaveLength(2);
  const { items } = await api.qrSettings({ user_id: bob });
  expect(items).toMatchObject([
    { kind: "wechat", legacy: true, audience: "owner" },
    { kind: "social", legacy: false, audience: "owner" },
  ]);
  const change = {
    user_id: bob,
    kind: upload.kind,
    audience: "connected" as const,
    revision: items[0]!.revision,
  };
  await expect(api.setQrAudience({ ...change, user_id: alice })).rejects.toThrow();
  await expect(api.setQrAudience({ ...change, kind: "social" })).rejects.toThrow();
  const next = await api.setQrAudience(change);
  expect(next.items[0]).toMatchObject({ legacy: false, audience: "connected" });
  const ticket = receipt(await section());
  expect(await image(ticket)).toEqual({ base64 });
  await api.saveQr(upload);
  await expect(api.setQrAudience(change)).rejects.toThrow();
  await expect(image(ticket)).rejects.toThrow();
  expect((await section()).items).toEqual([]);
  await api.saveQr({ ...upload, audience: "connected" });
  await expect(image(ticket)).rejects.toThrow();
  await api.removeQr({ user_id: bob, kind: "wechat" });
  expect((await api.qrSettings({ user_id: bob })).items).toMatchObject([{ kind: "social" }]);
});

it("同场承诺、本人身份、两个入口、版号、图片类别与入场编号不可互用，凭据至少 60 秒且至多两分钟", async () => {
  const {
    alice,
    bob,
    charlie,
    byId,
    reader,
    section,
    image,
    clock,
    book,
    event,
    arrive,
    host,
    people,
  } = room();
  await book.saveQr(bob, "wechat", bytes, "event");
  await book.saveQr(bob, "social", bytes, "event");
  const ticket = receipt(await section());
  const selected = receipt(await section(byId));
  expect(ticket).not.toBe(selected);
  expect(await image(selected, byId)).toEqual({ base64 });
  await expect(image(ticket, byId)).rejects.toThrow();
  await expect(image(selected, { ...reader, event_id: event })).rejects.toThrow();
  await expect(image(ticket, reader, "social")).rejects.toThrow();
  await expect(image(ticket, { ...reader, pub_no: 5 })).rejects.toThrow();
  await expect(image(ticket, { ...reader, viewer_id: charlie })).rejects.toThrow();
  await expect(image(ticket + "a")).rejects.toThrow();
  clock.setTime(clock.getTime() + 60_000);
  expect(await image(ticket)).toEqual({ base64 });
  clock.setTime(clock.getTime() + 60_000);
  await expect(image(ticket)).rejects.toThrow();
  const current = receipt(await section(byId));
  arrive(event, alice);
  await expect(image(current, byId)).rejects.toThrow();
  const renewed = receipt(await section(byId));
  await expect(image(renewed, { ...byId, event_id: host([alice, bob]) })).rejects.toThrow();
  people.set(bob, "deleting");
  await expect(image(renewed, byId)).rejects.toThrow();
});

it("主页先选最近的有效共同活动，有申请时优先原场，按编号只能读所指场次", async () => {
  const { alice, bob, host, rooms, event, section, byId, published, submit, arrive, book } = room();
  const newer = host([alice, bob]);
  rooms.get(newer)!.get(alice)!.joined_at = "2035-01-02T00:00:00Z";
  const unrelated = host([alice]);
  await book.saveQr(bob, "wechat", bytes, "event");
  expect(await section()).toMatchObject({ event_id: newer, state: "available" });
  await submit();
  expect(await section()).toMatchObject({ event_id: event, state: "outgoing" });
  await expect(section({ ...byId, event_id: unrelated })).rejects.toThrow();
  expect(await section({ ...byId, event_id: newer })).toMatchObject({
    event_id: newer,
    state: "available",
  });
  arrive(event, bob);
  expect(await section()).toMatchObject({ event_id: newer, state: "available" });
  published.get(newer)!.status = "draft";
  expect(await section()).toMatchObject({ event_id: event, state: "available" });
  rooms.get(event)!.delete(bob);
  await expect(section(byId)).rejects.toThrow();
  expect(await section()).toEqual({
    state: "different",
    viewer_id: alice,
    items: [{ kind: "wechat" }],
  });
});

it("过期独立好友仍能按授权互看，解除即删已脱钩行，换场再加不恢复旧图或重复统计", async () => {
  const group = room();
  const {
    alice,
    bob,
    book,
    event,
    clock,
    submit,
    decide,
    published,
    services,
    image,
    section,
    api,
    disconnect,
    host,
  } = group;
  await book.saveQr(bob, "wechat", bytes, "connected");
  const id = await submit();
  await decide(id, bob);
  published.get(event)!.ends_at = clock.toISOString();
  clock.setTime(clock.getTime() + 31 * 86_400_000);
  await expireIntroductions({ db, events: services.events, clock: () => clock });
  const stats = () => api.introductions({ event_id: event });
  expect(await stats()).toEqual({ sent: 1, accepted: 1 });
  const ticket = receipt(await section());
  expect(await image(ticket)).toEqual({ base64 });
  expect((await disconnect(id, bob)).status).toBe(204);
  expect(await db.select().from(contactGrants).where(eq(contactGrants.id, id))).toEqual([]);
  await expect(image(ticket)).rejects.toThrow();
  const next = await submit(alice, bob, host([alice, bob]));
  await decide(next, bob);
  await expect(image(ticket)).rejects.toThrow();
  expect(await stats()).toEqual({ sent: 1, accepted: 1 });
});
