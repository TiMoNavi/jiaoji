import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { createElement } from "react";
import type * as ReactServer from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import {
  DEFAULT_EVENT_SETTINGS,
  JOIN_POLICIES,
  joinOptions,
  type JoinPolicy,
} from "@jiaoji/schema";
import {
  previewHistory,
  readInvitation,
  ReadOnlyInvitation,
} from "../src/create-event/invitation-preview";
import { eventInfo } from "../src/create-event/model";
import { EventHome } from "../src/event-home";
import * as registration from "../src/join-button";
import * as claim from "../src/roster-claim";
import { EditSheet, finishEditor, previewRows } from "../src/create-event/preview";
import { parseInvitees } from "../src/create-event/roster";
import { example } from "./create-publish-fixture";

const next = createRequire(createRequire(import.meta.url).resolve("next/package.json"));
const { renderToStaticMarkup } = next("react-dom/server") as typeof ReactServer;
const source = { id: randomUUID(), code: "MAP234" };
const url = "https://paper.invalid/e/" + source.code;

afterEach(() => vi.restoreAllMocks());

function mockInvite(join: JoinPolicy, extra = {}) {
  const invitation = {
    code: source.code,
    status: "published",
    settings: { ...DEFAULT_EVENT_SETTINGS, entrances: ["内部入口"] },
    info: eventInfo(example(join)),
    join_policy: join,
    join_deadline: null,
    announcement: "请带一张纸",
    registration: "open",
    full: false,
    people_visibility: "public",
    viewer: { role: "organizer", state: "active", duties: ["admin"], event_id: source.id },
    audience: "内部说明",
    ...extra,
  };
  const request = vi.fn(async () => Response.json(invitation));
  vi.stubGlobal("fetch", request);
  return request;
}

it.each(JOIN_POLICIES)("主办方预览 %s 只读一次公开邀请，展示访客入口", async (join) => {
  const request = mockInvite(join);
  const signal = new AbortController().signal;
  const event = await readInvitation(source, signal);
  expect(event).toMatchObject({ viewer: null, people_visibility: "organizer" });
  expect(event).not.toHaveProperty("audience");
  expect(event.settings).not.toHaveProperty("entrances");
  const html = renderToStaticMarkup(createElement(ReadOnlyInvitation, { event, url }));
  expect(html).toContain("<fieldset disabled");
  expect(html).toContain('class="ev ev-frame"');
  expect(html).toContain('class="ev-facts"');
  expect(html).toContain("请带一张纸");
  expect(html).toContain(joinOptions[join].button + "</button>");
  expect(html).toMatch(/<button[^>]*class="ev-primary"[^>]*disabled=""/);
  expect(html).not.toContain("<dialog");
  expect(html).not.toMatch(/管理活动|已报名|内部说明|内部入口|木叶|AB0021|13700000001/);
  expect(html).not.toContain(source.id);
  expect(request).toHaveBeenCalledOnce();
  expect(request).toHaveBeenCalledWith(
    "/api/invites/MAP234",
    expect.objectContaining({ method: "GET", signal }),
  );
});

it("预览不挂载会处理名单和报名回跳的组件，正常邀请仍挂载两者", async () => {
  const join = vi.spyOn(registration, "JoinButton");
  const roster = vi.spyOn(claim, "RosterClaim");
  mockInvite("open");
  const event = await readInvitation(source, new AbortController().signal);
  renderToStaticMarkup(createElement(ReadOnlyInvitation, { event, url }));
  expect(join).not.toHaveBeenCalled();
  expect(roster).not.toHaveBeenCalled();
  renderToStaticMarkup(createElement(EventHome, { event, url, ended: false, activityPanel: null }));
  expect(join).toHaveBeenCalledOnce();
  expect(roster).toHaveBeenCalledOnce();
});

it.each([
  { registration: "open", label: "排候补", available: "true" },
  { registration: "paused", label: "报名暂停中", available: "false" },
  { registration: "closed", label: "报名已截止", available: "false" },
])("满员后也沿用访客看到的状态 $label", async ({ registration, label, available }) => {
  mockInvite("open", { full: true, registration });
  const event = await readInvitation(source, new AbortController().signal);
  const html = renderToStaticMarkup(createElement(ReadOnlyInvitation, { event, url }));
  expect(html).toContain('disabled="" data-available="' + available + '">' + label + "</button>");
  expect(html).toContain("核对名单</button>");
});

it("已取消的活动只显示活动名与取消状态，不带主办人能看到的原因", async () => {
  mockInvite("open", {
    status: "cancelled",
    cancellation: { at: "2027-01-01T08:00:00Z", reason: "仅告诉成员的原因" },
  });
  const event = await readInvitation(source, new AbortController().signal);
  expect(event).not.toHaveProperty("cancellation");
  const html = renderToStaticMarkup(createElement(ReadOnlyInvitation, { event, url }));
  expect(html).toContain("竹林纸桥");
  expect(html).toContain("已取消");
  expect(html).not.toMatch(/仅告诉成员|报名|邀请码|请带一张纸/);
});

it.each([
  { code: "MXY678" },
  { status: "draft" },
  { info: null },
  { viewer: { role: "organizer", state: "active", duties: [], event_id: randomUUID() } },
])("不展示串场、草稿或不完整的邀请（%#）", async (extra) => {
  mockInvite("open", extra);
  await expect(readInvitation(source, new AbortController().signal)).rejects.toThrow(/邀请/);
});

function browser() {
  const state = { preserved: { route: "原页面的信息" } };
  const history = { state, pushState: vi.fn(), back: vi.fn() };
  const location = { href: "https://paper.invalid/organizer/fixture#event-invite" };
  const navigation = { currentEntry: { key: "当前记录" } };
  const page = Object.assign(new EventTarget(), { history, location, navigation });
  vi.stubGlobal("window", page);
  const close = vi.fn();
  const start = () => previewHistory({ close } as unknown as HTMLDialogElement);
  return { page, history, location, navigation, close, start };
}

it("浏览器后退只关预览，不再后退一页，也不覆盖后台锚点或框架状态", () => {
  const { page, history, close, start, location } = browser();
  const done = start();
  expect(history.pushState).toHaveBeenCalledWith(history.state, "");
  expect(location.href).toMatch(/#event-invite$/);
  page.dispatchEvent(new Event("popstate"));
  done?.();
  page.dispatchEvent(new Event("popstate"));
  expect(close).toHaveBeenCalledOnce();
  expect(history.back).not.toHaveBeenCalled();
});

it("点关闭或 Escape 时仅清掉预览的历史记录，别处已导航就不往回走", () => {
  const { history, start, navigation, page, close } = browser();
  start()?.();
  expect(history.back).toHaveBeenCalledOnce();
  page.dispatchEvent(new Event("popstate"));
  expect(close).not.toHaveBeenCalled();
  const done = start();
  navigation.currentEntry.key = "别的页面";
  done?.();
  expect(history.back).toHaveBeenCalledOnce();
});

it("浏览器不允许写入历史时保留普通弹窗", () => {
  const { history, start } = browser();
  history.pushState.mockImplementation(() => {
    throw new Error("禁止写入");
  });
  expect(start()).toBeUndefined();
  expect(history.back).not.toHaveBeenCalled();
});

function editor(roster: string, informed: boolean) {
  const form = { ...example("roster"), roster, informed };
  const html = renderToStaticMarkup(
    createElement(EditSheet, { field: "roster", form, edit: vi.fn(), close: vi.fn() }),
  );
  return { html, form };
}

it("只写名字时保留具体行号，完成后把光标放在该行末尾，取消入口仍在", () => {
  const roster = "木叶 学号 AB0021\n\n小星\n小竹 学号 AB0028";
  const { html, form } = editor(roster, true);
  const { invalidLine, error } = parseInvitees(roster);
  expect(invalidLine).toBe(3);
  expect(html).toContain('aria-describedby="ce-roster-error"');
  expect(html).toContain('data-invalid-line="3"');
  expect(html).toContain(">取消</button>");
  expect(previewRows(form)).toContainEqual(["roster", "名单", error]);
  const target = {
    focus: vi.fn(),
    setSelectionRange: vi.fn(),
    scrollIntoView: vi.fn(),
    dataset: { invalidLine: String(invalidLine) },
    value: roster,
  };
  const dialog = { querySelector: () => target, close: vi.fn() };
  finishEditor(dialog as unknown as HTMLDialogElement);
  expect(target.focus).toHaveBeenCalledOnce();
  const end = roster.indexOf("\n小竹");
  expect(target.setSelectionRange).toHaveBeenCalledWith(end, end);
  expect(dialog.close).not.toHaveBeenCalled();
});

it("未粘贴名单先提示名单，修好数据再聚焦告知勾选框，两项都有才收起", () => {
  const roster = "木叶 学号 AB0021";
  expect(editor("", false).html).toContain("请先粘贴名单");
  expect(editor("", false).html).not.toContain("ce-consent-error");
  expect(editor(roster, false).html).toContain('aria-describedby="ce-consent-error"');
  expect(editor(roster, true).html).not.toContain('aria-invalid="true"');
  const consent = { dataset: {}, focus: vi.fn(), scrollIntoView: vi.fn() };
  const invalid = vi.fn().mockReturnValueOnce(consent).mockReturnValue(null);
  const dialog = { querySelector: invalid, close: vi.fn() };
  finishEditor(dialog as unknown as HTMLDialogElement);
  expect(consent.focus).toHaveBeenCalledOnce();
  expect(dialog.close).not.toHaveBeenCalled();
  finishEditor(dialog as unknown as HTMLDialogElement);
  expect(dialog.close).toHaveBeenCalledOnce();
});
