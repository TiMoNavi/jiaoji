import { randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import type { EventSummary, NotificationItem, NotificationKind } from "@jiaoji/schema";
import {
  actOnNotification,
  latestParticipation,
  participationNotice,
} from "../src/member/news/requests";

const eventId = randomUUID();
const eventHref = "/e/PAPER5";
const card = { eventId, eventHref };
const event: EventSummary = {
  id: eventId,
  role: "member",
  title: "纸艺体验",
  member_count: 1,
  location: "二号展厅",
  starts_at: null,
  ends_at: null,
  code: "PAPER5",
  state: "active",
  status: "cancelled",
};
const item = (kind: NotificationKind): NotificationItem => ({
  id: randomUUID(),
  kind,
  title: "本场通知",
  occurred_at: "2026-12-30T08:00:00Z",
  read_at: null,
});
const target = (kind: NotificationKind) => ({
  kind,
  event_id: eventId,
  target_id: eventId,
  version: 3,
});

function fixture(result: object, record?: EventSummary) {
  const request = vi.fn().mockResolvedValueOnce(Response.json(result));
  if (record) request.mockResolvedValueOnce(Response.json({ joined: [record], organized: [] }));
  request.mockResolvedValueOnce(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", request);
  return request;
}
const controller = () => new AbortController().signal;
const available = (kind: NotificationKind) => ({ status: "available", target: target(kind) });
afterEach(() => vi.unstubAllGlobals());

it.each([
  ["event_change", "intro"],
  ["waitlist_promoted", "registration"],
  ["approval", "registration"],
] as const)("%s 在场内核实目标后只标记本条，再去对应页面", async (kind, destination) => {
  const request = fixture(available(kind));
  const action = { item: item(kind), mode: "open" } as const;
  const result = await actOnNotification(eventId, action, controller());
  expect(result).toEqual({ destination, mark: true });
  const path = "/api/events/" + eventId + "/notifications/" + action.item.id;
  expect(request.mock.calls.map(([url]) => url)).toEqual([path + "/open", path + "/read"]);
});

it.each(["pending", "waitlisted"] as const)(
  "取消后 %s 只能回自己那张卡片，旧入场链接也不生效",
  async (state) => {
    const action = { item: item("event_cancelled"), mode: "open" } as const;
    const request = fixture(available("event_cancelled"), { ...event, state });
    const result = await actOnNotification(eventId, action, controller(), card);
    expect(result).toEqual({ href: "/events#event-" + eventId, mark: true });
    expect(request.mock.calls[1]![0]).toBe("/api/events");
    expect(request.mock.calls[2]![0]).toMatch(/\/read$/);
    expect(JSON.stringify(result)).not.toContain(event.code);
  },
);

it("只有本场已报名成员可从取消通知到有效邀请页，重看不重复写入", async () => {
  const action = {
    item: { ...item("event_cancelled"), read_at: new Date().toISOString() },
    mode: "open",
  } as const;
  for (const source of [card, undefined]) {
    const request = fixture(available("event_cancelled"), event);
    expect(await actOnNotification(eventId, action, controller(), source)).toEqual({
      href: eventHref,
      mark: false,
    });
    expect(request).toHaveBeenCalledTimes(2);
  }
});

it("原报名卡片已递补时用本次活动链接，仍在候补时只看自己的进度", async () => {
  const record = { ...event, status: "published" } as const;
  const progress = { item: item("approval"), mode: "open" } as const;
  fixture(available("approval"), { ...record, state: "waitlisted" });
  expect(await actOnNotification(eventId, progress, controller(), { eventId })).toMatchObject({
    href: "/events#event-" + eventId,
  });
  const next = { item: item("waitlist_promoted"), mode: "open" } as const;
  fixture(available("waitlist_promoted"), record);
  expect(await actOnNotification(eventId, next, controller(), { eventId })).toMatchObject({
    href: eventHref + "#registration",
  });
});

it("场次、目标、通知类型或实例错配时不跳转、不标读", async () => {
  for (const kind of [
    "approval",
    "event_change",
    "waitlist_promoted",
    "event_cancelled",
  ] as const) {
    const notice = item(kind);
    expect(participationNotice(notice)).toBe(true);
    for (const override of [
      { event_id: randomUUID() },
      { target_id: randomUUID() },
      { instance_id: randomUUID() },
      { kind: "schedule" },
    ]) {
      const request = fixture({ status: "available", target: { ...target(kind), ...override } });
      const result = actOnNotification(eventId, { item: notice, mode: "open" }, controller());
      await expect(result).rejects.toThrow("通知内容有变化");
      expect(request).toHaveBeenCalledTimes(1);
    }
  }
  expect(participationNotice(item("team_request"))).toBe(false);
});

it("卡片换码、跨场或报名已失效时不标记原消息，不使用外部链接", async () => {
  const action = { item: item("event_cancelled"), mode: "open" } as const;
  for (const changed of [
    { id: randomUUID() },
    { state: "left" },
    { state: "removed" },
    { code: "PAPER2" },
    { status: "published" },
    { role: "organizer" },
  ] as const) {
    const request = fixture(available("event_cancelled"), { ...event, ...changed });
    await expect(actOnNotification(eventId, action, controller(), card)).rejects.toThrow(
      "我的活动",
    );
    expect(request).toHaveBeenCalledTimes(2);
  }
  for (const eventHref of ["https://example.invalid/", "/e/PAPER5?join=1"]) {
    const request = fixture(available("event_cancelled"), event);
    await expect(
      actOnNotification(eventId, action, controller(), { eventId, eventHref }),
    ).rejects.toThrow("活动链接");
    expect(request).toHaveBeenCalledTimes(2);
  }
});

it("已失效的递补只提示原因，不误读、不回跳", async () => {
  const request = fixture({ status: "expired", message: "这次报名已失效" });
  const action = { item: item("waitlist_promoted"), mode: "open" } as const;
  expect(await actOnNotification(eventId, action, controller())).toEqual({
    message: "这次报名已失效",
    mark: false,
  });
  expect(request).toHaveBeenCalledTimes(1);
});

it("报名后获得管理权限的人从管理列表看取消，真实创建者不显示无权读取的通知", async () => {
  const action = { item: item("event_cancelled"), mode: "open" } as const;
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json(available("event_cancelled")))
    .mockResolvedValueOnce(
      Response.json({ joined: [], organized: [{ ...event, role: "organizer" }] }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(Response.json({ error: { code: "forbidden" } }, { status: 403 }))
    .mockResolvedValueOnce(Response.json({ error: { code: "unavailable" } }, { status: 503 }));
  vi.stubGlobal("fetch", request);
  expect(await actOnNotification(eventId, action, controller(), card)).toEqual({
    href: eventHref,
    mark: true,
  });
  await expect(latestParticipation(eventId, controller())).resolves.toBeUndefined();
  await expect(latestParticipation(eventId, controller())).rejects.toMatchObject({
    code: "unavailable",
  });
});

it("本人已核实的审核结果在名单中找不到时仍能确认已读，不能借此跳回场内", async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json(available("approval")))
    .mockResolvedValueOnce(Response.json({ joined: [], organized: [] }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", request);
  const action = { item: item("approval"), mode: "open" } as const;
  const result = await actOnNotification(eventId, action, controller(), card);
  expect(result).toEqual({ receipt: expect.stringContaining("请联系主办方"), mark: true });
  expect(request.mock.calls[2]![0]).toMatch(/\/read$/);
});
