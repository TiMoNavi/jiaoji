import { randomUUID } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import type { MemberHome, NotificationItem, NotificationKind } from "@jiaoji/schema";
import { HomeNews, NotificationCenter } from "../../../packages/features/event/src/member/news";
import {
  actOnNotification,
  loadNotifications,
  newsError,
} from "../../../packages/features/event/src/member/news/requests";

const eventId = randomUUID();
const root = "/api/events/" + eventId + "/notifications";
const now = "2032-02-08T16:15:00.000Z";
const signal = new AbortController().signal;
const item: NotificationItem = {
  id: randomUUID(),
  kind: "schedule",
  title: "活动日程有调整",
  occurred_at: "2032-02-08T16:03:00.000Z",
  read_at: null,
};

function render(notifications: MemberHome["notifications"], Component = HomeNews) {
  const home = {
    as_of: now,
    event_id: eventId,
    time_zone: "Asia/Shanghai",
    phase_version: 2,
    notifications,
  } as MemberHome;
  return renderToStaticMarkup(createElement(Component, { home, open: vi.fn(), refresh: vi.fn() }));
}

function responses(...replies: Response[]) {
  const request = vi.fn(async (_url: string, _init: RequestInit) => {
    const reply = replies.shift();
    if (!reply) throw Error("意外请求");
    return reply;
  });
  vi.stubGlobal("fetch", request);
  return request;
}

function available(kind: NotificationKind, id: string = randomUUID()) {
  const version = kind === "team_request" ? 1 : 2;
  return { status: "available", target: { kind, event_id: eventId, target_id: id, version } };
}

const saved = () => new Response(null, { status: 204 });

afterEach(() => vi.unstubAllGlobals());

it("首页只取最近两条，按活动时区区分今天与昨天，已读行不画未读点", () => {
  const before = {
    ...item,
    id: randomUUID(),
    title: "昨日",
    occurred_at: "2032-02-08T15:59:00Z",
    read_at: now,
  };
  const older = { ...item, id: randomUUID(), title: "更早的一条" };
  const html = render({ unread_count: 2, items: [item, before, older] });
  expect(html).toContain('class="mh-card mh-news"');
  expect(html).toContain('aria-label="全部通知"');
  expect(html).toContain("未读，活动日程有调整");
  expect(html).toContain("已读，昨日");
  expect(html).toContain(">00:03</time>");
  expect(html).toContain(">2 月 8 日</time>");
  expect(html.match(/mh-news-unread/g)).toHaveLength(1);
  expect(html).not.toContain(older.title);
});

it("少于两条不补通知，跨年标明年份，空列表与无法读取分开提示", () => {
  const old = { ...item, occurred_at: "2031-12-31T12:00:00Z" };
  const html = render({ unread_count: 1, items: [old] });
  expect(html).toContain(">2031 年 12 月 31 日</time>");
  expect(html.match(/mh-news-item/g)).toHaveLength(1);
  expect(render({ unread_count: 0, items: [] })).toContain("本场暂无通知");
  expect(render(null)).toContain("重试");
  expect(render(null)).not.toContain("暂无通知");
});

it("历史未确认前不展示首页摘要，权限变化时隐藏原文", () => {
  const summary = { unread_count: 1, items: [item] };
  const initial = render(summary, NotificationCenter);
  expect(initial).toContain("正在读取通知");
  expect(initial).not.toContain(item.title);
  const masked = render({ ...summary, items: [{ ...item, kind: null }] });
  expect(masked).toContain("联系主办方");
  expect(masked).not.toContain(item.title);
});

it("按本场翻页，每一页都取服务端给出的未读总数", async () => {
  const first = { unread_count: 3, items: [item], next_cursor: item.id };
  const second = { unread_count: 2, items: [], next_cursor: null };
  const call = responses(Response.json(first), Response.json(second));
  expect(await loadNotifications(eventId, signal)).toEqual(first);
  expect(await loadNotifications(eventId, signal, first.next_cursor)).toEqual(second);
  expect(call.mock.calls.map(([url]) => url)).toEqual([root, root + "?cursor=" + item.id]);
  for (const [, settings] of call.mock.calls)
    expect(settings).toMatchObject({ method: "GET", cache: "no-store", signal });
});

it.each([
  ["approval", "registration"],
  ["phase", "intro"],
  ["announcement", "announcement"],
  ["schedule", "schedule"],
  ["team_request", "team"],
  ["team_result", "team"],
  ["introduction", "inbox"],
  ["introduction_result", "inbox"],
  ["export_ending", "reports"],
  ["export_week", "reports"],
  ["export_day", "reports"],
] as const)("%s 先核对目标，再标已读，只打开 %s", async (kind, destination) => {
  const grantId = destination === "inbox" ? randomUUID() : undefined;
  const activity = destination === "schedule" || destination === "team";
  const opened = available(kind, activity ? randomUUID() : (grantId ?? eventId));
  const call = responses(Response.json(opened), saved());
  const action = { item: { ...item, kind }, mode: "open" } as const;
  expect(await actOnNotification(eventId, action, signal)).toStrictEqual({
    destination,
    mark: true,
    ...(grantId ? { grantId } : {}),
    ...(activity ? { notice: opened.target } : {}),
  });
  expect(call.mock.calls.map(([url, options]) => [url, options.method])).toEqual([
    [root + "/" + item.id + "/open", "GET"],
    [root + "/" + item.id + "/read", "POST"],
  ]);
});

it("多人想认识时只打开本场收件箱，不附带单人的介绍编号", async () => {
  const opened = available("introduction", eventId);
  const call = responses(Response.json(opened), saved());
  const request = { ...item, kind: "introduction" as const, title: "有 3 人想认识你" };
  const result = await actOnNotification(eventId, { item: request, mode: "open" }, signal);
  expect(result).toStrictEqual({ destination: "inbox", mark: true });
  expect(call.mock.calls.map(([url]) => url)).toEqual([
    root + "/" + item.id + "/open",
    root + "/" + item.id + "/read",
  ]);
});

it("广场公告走广场，重复打开已读通知仍核对权限，不重复写入", async () => {
  const call = responses(Response.json(available("announcement")));
  const read = { ...item, kind: "announcement", read_at: now } as const;
  const result = await actOnNotification(eventId, { item: read, mode: "open" }, signal);
  expect(result).toEqual({ destination: "plaza", mark: false });
  expect(call).toHaveBeenCalledTimes(1);
});

it("单条与全部标已读不顺便打开业务内容", async () => {
  const call = responses(saved(), saved());
  await actOnNotification(eventId, { item, mode: "read" }, signal);
  await actOnNotification(eventId, "all", signal);
  expect(call.mock.calls.map(([url, options]) => [url, options.method])).toEqual([
    [root + "/" + item.id + "/read", "POST"],
    [root + "/read-all", "POST"],
  ]);
});

it("过期时提示回活动，未获授权时收起内容，不打开旧目标", async () => {
  const message = "内容已失效，请回活动查看最新信息。";
  const call = responses(
    Response.json({ status: "expired", message }),
    saved(),
    Response.json({ status: "forbidden", message: "请联系主办方" }),
  );
  const action = { item, mode: "open" } as const;
  expect(await actOnNotification(eventId, action, signal)).toEqual({ message, mark: true });
  await expect(actOnNotification(eventId, action, signal)).rejects.toMatchObject({
    code: "forbidden",
  });
  expect(call).toHaveBeenCalledTimes(3);
});

it.each([{ event_id: randomUUID() }, { kind: "phase" }, { url: "https://example.invalid" }])(
  "拒绝跨场、类别改变或携带外部地址的目标 %o",
  async (change) => {
    const data = available("schedule");
    const call = responses(Response.json({ ...data, target: { ...data.target, ...change } }));
    await expect(actOnNotification(eventId, { item, mode: "open" }, signal)).rejects.toThrow();
    expect(call).toHaveBeenCalledTimes(1);
  },
);

it("核对期间换场会终止后续操作", async () => {
  const controller = new AbortController();
  const call = responses(Response.json(available("schedule")));
  const action = actOnNotification(eventId, { item, mode: "open" }, controller.signal);
  controller.abort();
  await expect(action).rejects.toMatchObject({ name: "AbortError" });
  expect(call).toHaveBeenCalledTimes(1);
});

it("已读提交失败保留原因，不自动重放写操作", async () => {
  const error = { code: "unavailable", message: "无法保存已读状态，请稍后重试。" };
  const call = responses(
    Response.json(available("schedule")),
    Response.json({ error }, { status: 503 }),
  );
  const action = actOnNotification(eventId, { item, mode: "open" }, signal);
  expect(await action.catch(newsError)).toBe(error.message);
  expect(call).toHaveBeenCalledTimes(2);
});

it.each(["post", "team", "project"])(
  "本人举报结果 %s 只展示处理结论，不显示被举报内容、身份或理由",
  async (kind) => {
    const data = available("report_result");
    const record = {
      id: data.target.target_id,
      event_id: eventId,
      target_id: randomUUID(),
      target_kind: kind,
      activity_id: kind === "post" ? null : randomUUID(),
      status: "hidden",
      reason: "personal_data",
      version: 2,
      created_at: item.occurred_at,
      resolved_at: now,
    };
    const missing = Response.json(
      { error: { code: "not_found", message: "找不到这条举报" } },
      { status: 404 },
    );
    const call = responses(
      Response.json(data),
      ...(kind === "post" ? [] : [missing]),
      Response.json(record),
      saved(),
    );
    const report = { ...item, kind: "report_result" } as const;
    const result = await actOnNotification(eventId, { item: report, mode: "open" }, signal);
    expect(result.message).toContain("主办方已撤下");
    expect(result.message).not.toContain(record.target_id);
    expect(result.message).not.toContain(record.reason);
    const prefix = kind === "post" ? "" : "/activities";
    expect(call.mock.calls.at(-2)?.[0]).toBe(
      `/api/events/${eventId}${prefix}/content-reports/${record.id}`,
    );
  },
);

it.each(["approval", "phase", "export_week"] as const)("%s 只能指向当前活动本身", async (kind) => {
  const call = responses(Response.json(available(kind)));
  const action = { item: { ...item, kind }, mode: "open" } as const;
  await expect(actOnNotification(eventId, action, signal)).rejects.toMatchObject({ code: "gone" });
  expect(call).toHaveBeenCalledTimes(1);
});

it("举报结果换版后不展示过期结论", async () => {
  const data = available("report_result");
  const report = { ...item, kind: "report_result" } as const;
  const record = {
    id: data.target.target_id,
    event_id: eventId,
    target_id: randomUUID(),
    target_kind: "post",
    activity_id: null,
    status: "kept",
    reason: "advertising",
    version: 3,
    created_at: item.occurred_at,
    resolved_at: now,
  };
  const call = responses(Response.json(data), Response.json(record));
  await expect(
    actOnNotification(eventId, { item: report, mode: "open" }, signal),
  ).rejects.toMatchObject({ code: "gone" });
  expect(call).toHaveBeenCalledTimes(2);
});
