import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { createElement } from "react";
import type * as ReactServer from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { ApiFailure } from "@jiaoji/api-client";
import {
  DEFAULT_EVENT_SETTINGS,
  EMPTY_EVENT_INFO,
  defaultEventKind,
  type OwnedEvent,
} from "@jiaoji/schema";
import { Announcement, LastAnnouncement } from "../src/manage/announcement";
import { announcementAuthor, recapProposal } from "../src/manage/announcement-author";
import {
  announcementRequest,
  changedAnnouncement,
  publicAnnouncement,
  recipients,
  reconcile,
  submitAnnouncement,
} from "../src/manage/announcement-delivery";

const next = createRequire(createRequire(import.meta.url).resolve("next/package.json"));
const { renderToStaticMarkup } = next("react-dom/server") as typeof ReactServer;
const current: OwnedEvent = {
  id: randomUUID(),
  status: "published",
  code: "MAP234",
  kind: defaultEventKind,
  join_policy: "open",
  people_visibility: "members",
  registration_paused: false,
  join_deadline: null,
  audience: "",
  announcement: "旧场提醒",
  announcement_public: true,
  announcement_revision: 4,
  announcement_recipient_count: 5,
  settings: DEFAULT_EVENT_SETTINGS,
  info: { ...EMPTY_EVENT_INFO, title: "白帆手工会" },
  member_count: 6,
  pending_count: 2,
  waitlisted_count: 3,
  is_owner: false,
};
const message = "请到一楼集合";
const attempt = announcementRequest(current, message);
const saved: OwnedEvent = { ...current, ...attempt, announcement_revision: 5 };
const lost = new ApiFailure("network", "连接中断");
const authorId = randomUUID();
const body = { ...attempt, expected_user_id: authorId };
afterEach(() => vi.unstubAllGlobals());

function render(event: OwnedEvent, anchor: string, text?: string) {
  const start = vi.fn();
  const onChange = vi.fn();
  const html = renderToStaticMarkup(
    createElement(Announcement, {
      event,
      onChange,
      route: { anchor, close: vi.fn() },
      proposal: {
        draft: text ? { text, hint: "请先核对草稿" } : undefined,
        busy: false,
        start,
        author: announcementAuthor(),
        load: vi.fn(),
        error: undefined,
        issue: "",
        loading: false,
      },
    }),
  );
  expect(start).not.toHaveBeenCalled();
  expect(onChange).not.toHaveBeenCalled();
  return html;
}

it("发通知前显示实际收件人数、排除项及渠道，默认不公开", () => {
  const html = render({ ...current, announcement: "" }, "announcement");
  expect(html).toContain("按当前报名情况，预计通知 5 位已报名的人");
  expect(html).toContain("不含你本人、待审核和候补的人");
  expect(html).toContain("仅发站内通知，不发短信或微信");
  expect(html).toContain("默认仅本场成员可见");
  expect(html).toMatch(/type="checkbox"/);
  expect(html).not.toContain("checked=");
  expect(html).toContain("发送通知");
});

it("起草回顾保留可编辑的正文和发送按钮，不继承上一条通知的公开范围", () => {
  const html = render(current, "recap", "感谢大家来做纸桥");
  expect(html).toContain("请先核对草稿");
  expect(html).toMatch(/<textarea[^>]*aria-label="回顾内容"[^>]*>感谢大家来做纸桥<\/textarea>/);
  expect(html).not.toMatch(/checked=|readOnly=|撤下公告/);
  expect(html).toContain("确认发送回顾");
  expect(html).toContain("预计通知 5 位已报名的人");
  expect(attempt).toEqual({
    announcement: message,
    announcement_public: false,
    announcement_revision: 4,
  });
  expect(announcementRequest(current, message, true).announcement_public).toBe(true);
  expect(announcementRequest(current, "  ", true).announcement_public).toBe(false);
});

it("只改范围会说明不重发，最近的通知能复制群消息、修改或撤下", () => {
  expect(render(current, "announcement")).toContain("只改可见范围，不重复发通知");
  const html = renderToStaticMarkup(createElement(LastAnnouncement, { event: saved }));
  expect(html).toContain(message);
  expect(html).toContain("仅本场成员可见");
  expect(html).toContain("复制群消息");
  expect(html).toContain("修改或撤下");
  expect(html).not.toMatch(/已发微信|已发送短信/);
});

it("旧数据不重复扣除创建者，版本、正文或范围变化都要重新核对", () => {
  const old = {
    ...current,
    announcement_public: undefined,
    announcement_recipient_count: undefined,
  };
  expect(publicAnnouncement(old)).toBe(true);
  expect(recipients(old)).toBe(5);
  expect(recipients({ ...old, is_owner: true })).toBe(6);
  expect(recipients({ ...old, member_count: 0 })).toBe(0);
  expect(recipients({ ...old, announcement_recipient_count: 6 })).toBe(6);
  expect(changedAnnouncement(old, current)).toBe(false);
  for (const edit of [
    { announcement_public: false },
    { announcement_revision: 7 },
    { announcement: message },
  ])
    expect(changedAnnouncement(current, { ...current, ...edit })).toBe(true);
});

function install(response: unknown, latest?: unknown, switchAt?: number) {
  const calls: { method: string; body: unknown }[] = [];
  const other = randomUUID();
  let reads = 0;
  vi.stubGlobal("document", {});
  vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
    if (path === "/api/account/me") {
      reads++;
      return Response.json({ id: switchAt && reads >= switchAt ? other : authorId });
    }
    const method = init.method!;
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, body });
    const result = method === "GET" ? latest : response;
    if (result instanceof ApiFailure) {
      if (result.code === "network") throw result;
      return Response.json(
        { error: { code: result.code, message: result.message } },
        { status: 403 },
      );
    }
    return Response.json(result);
  });
  const author = announcementAuthor();
  const signal = new AbortController().signal;
  const actions = { author, signal, update: vi.fn(), checking: vi.fn() };
  return { calls, actions };
}

async function submit(response: unknown, latest?: unknown, switchAt?: number) {
  const { calls, actions } = install(response, latest, switchAt);
  await actions.author(actions.signal);
  const confirm = vi.fn();
  const errors: unknown[] = [];
  await submitAnnouncement(current, attempt, actions).then(confirm, (error) => errors.push(error));
  return { ...actions, confirm, calls, errors };
}

it("回执丢失或不完整后只读一次，核对同一场的下一版和可见范围", async () => {
  for (const response of [lost, null, { ...saved, id: randomUUID() }]) {
    const result = await submit(response, saved);
    expect(result.calls).toEqual([
      { method: "PATCH", body },
      { method: "GET", body: undefined },
    ]);
    expect(result.confirm).toHaveBeenCalledWith({ saved, checked: true, scopeOnly: false });
    expect(result.errors).toEqual([]);
  }
});

it("读取到旧公告、别人的修改或其他活动，不报发送成功，也不自动重发", async () => {
  for (const latest of [
    current,
    { ...saved, announcement_public: true },
    { ...saved, announcement_revision: 7 },
    { ...saved, id: randomUUID() },
    { ...saved, status: "cancelled" },
    lost,
  ]) {
    const result = await submit(lost, latest);
    expect(result.calls.map((call) => call.method)).toEqual(["PATCH", "GET"]);
    expect(result.confirm).not.toHaveBeenCalled();
    expect(result.errors).toHaveLength(1);
  }
});

it("正常响应只需一次提交，拒绝访问时不再读取", async () => {
  const issued = await submit(saved);
  expect(issued.calls).toEqual([{ method: "PATCH", body }]);
  expect(issued.confirm).toHaveBeenCalledWith({ saved, checked: false, scopeOnly: false });
  const denied = await submit(new ApiFailure("forbidden", "没有权限"));
  expect(denied.calls).toHaveLength(1);
  expect(denied.confirm).not.toHaveBeenCalled();
  expect(denied.errors).toHaveLength(1);
});

it("旧接口没有可见范围与版本，只显示刷新提示，不提交正文", async () => {
  const old = { ...current, announcement_public: undefined, announcement_revision: undefined };
  const { actions, calls } = install(saved);
  expect(render(old, "announcement")).toContain("请刷新后再试");
  await expect(submitAnnouncement(old, attempt, actions)).rejects.toThrow("无法核对公告可见范围");
  expect(calls).toEqual([]);
});

it("核对期间已收到更新版本，不能用旧回执覆盖最新正文", () => {
  const update = vi.fn();
  const newer = { ...saved, announcement: "新消息", announcement_revision: 6 };
  expect(() => reconcile(newer, saved, update)).toThrow("公告又有变动");
  reconcile(saved, saved, update);
  expect(update).not.toHaveBeenCalled();
  reconcile(current, saved, update);
  expect(update).toHaveBeenCalledWith(saved);
});

it("两位管理员切换，发送前、回读前和采纳回执前均须核对账号", async () => {
  for (const [response, switchAt, requests] of [
    [saved, 2, []],
    [saved, 3, ["PATCH"]],
    [lost, 3, ["PATCH"]],
    [lost, 4, ["PATCH", "GET"]],
  ] as const) {
    const result = await submit(response, saved, switchAt);
    expect(result.calls.map((call) => call.method)).toEqual(requests);
    expect(result.update).not.toHaveBeenCalled();
    expect(result.confirm).not.toHaveBeenCalled();
    expect(result.errors[0]).toMatchObject({ code: "unauthorized" });
  }
});

it("起草前后都核对同一人，换号不展示回顾，未换号时无需预先缓存", async () => {
  const draft = { text: "感谢大家的关注", source: "ai" };
  for (const switchAt of [2, 3, undefined]) {
    const { actions, calls } = install(draft, undefined, switchAt);
    await actions.author(actions.signal);
    const result = recapProposal(current.id, actions.author, actions.signal);
    if (switchAt) await expect(result).rejects.toThrow("登录账号已变化");
    else await expect(result).resolves.toMatchObject({ text: draft.text });
    expect(calls.map((call) => call.method)).toEqual(switchAt === 2 ? [] : ["POST"]);
  }
});

it("网络或模型失败时用中性草稿，账号、权限和资料有变必须中止", async () => {
  for (const code of [
    "network",
    "upstream_failed",
    "rate_limited",
    "conflict",
    "forbidden",
    "unauthorized",
  ] as const) {
    const { actions } = install(new ApiFailure(code, "请重新核对"));
    const result = recapProposal(current.id, actions.author, actions.signal);
    if (["network", "upstream_failed", "rate_limited"].includes(code)) {
      const fallback = await result;
      expect(fallback.hint).toContain("通用草稿");
      expect(fallback.text).not.toMatch(/签到|到场|参加|作品|日程/);
    } else await expect(result).rejects.toMatchObject({ code });
  }
});
