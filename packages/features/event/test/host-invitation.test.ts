import { createRequire } from "node:module";
import { createElement } from "react";
import type * as ReactServer from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { JOIN_POLICIES, joinOptions, type JoinPolicy, type OwnedEvent } from "@jiaoji/schema";
import * as copy from "@jiaoji/web-kit/event/copy-button";
import { invitation } from "../src/create-event/success";
import { Invitation, SharePanel } from "../src/manage/communication";
import { invitationContentKey, InvitationPreview } from "../src/create-event/invitation-preview";
import { PosterDialog } from "../src/poster-dialog";
import { destination } from "../src/manage/navigation";
import type { Stage } from "../src/manage/overview-model";
import { example, install } from "./create-publish-fixture";

const next = createRequire(createRequire(import.meta.url).resolve("next/package.json"));
const { renderToStaticMarkup } = next("react-dom/server") as typeof ReactServer;
const origin = "https://paper.invalid";
const hash = "#event-invite";

afterEach(() => vi.restoreAllMocks());

function published(join: JoinPolicy = "approval"): OwnedEvent {
  const { state } = install({ ...example(join), description: "带一张纸来试试" });
  return { ...state.event, status: "published", code: "MAP234" };
}

function invitationState(event: OwnedEvent, stage: Stage = "未开始") {
  vi.stubGlobal("window", { location: { origin, hash } });
  return {
    event,
    stage,
    ended: stage === "已结束" || stage === "已取消",
    pending: false,
    route: { ...destination(hash), close: vi.fn() },
    onChange: vi.fn(),
  };
}

function render(event: OwnedEvent, stage: Stage = "未开始") {
  return renderToStaticMarkup(createElement(Invitation, invitationState(event, stage)));
}

function invitationControls(event: OwnedEvent) {
  const [art, share] = Invitation(invitationState(event)).props.children;
  const [, actions] = art.type(art.props).props.children;
  const [, buttons] = actions.props.children;
  const [poster, preview] = buttons.props.children;
  expect(share.type).toBe(SharePanel);
  expect(poster.type).toBe(PosterDialog);
  expect(preview.type).toBe(InvitationPreview);
  return { share: share.key, poster: poster.key, preview: preview.key };
}

it("换码只重置海报与分享操作，保留预览外层和返回记录", () => {
  const event = published();
  const before = invitationControls(event);
  const after = invitationControls({ ...event, code: "MXY678" });
  expect(after.share).not.toBe(before.share);
  expect(after.poster).not.toBe(before.poster);
  expect(after.preview).toBe(before.preview);
  expect(invitationControls({ ...event, member_count: 1 })).toEqual(before);
});

it("同码改期、改为只限名单或更换背景后清除旧海报，不打断换码或关闭邀请预览", () => {
  const event = published();
  const before = invitationControls(event);
  const changes = [
    { join_policy: "roster" as const },
    { info: { ...event.info, starts_at: "2027-01-02T09:00:00Z", time_pending: false } },
    { info: { ...event.info, location: "竹林大厅" } },
    { settings: { ...event.settings, poster_id: "bd07d8e1-984d-4584-a847-2194924c0815" } },
  ];
  for (const change of changes) {
    const after = invitationControls({ ...event, ...change });
    expect(after.poster).not.toBe(before.poster);
    expect(after.share).toBe(before.share);
    expect(after.preview).toBe(before.preview);
  }
});

it("同码改期、更改内容、满员或取消后，已打开的预览重新读取公开邀请", () => {
  const event = published();
  const key = invitationContentKey(event, 0);
  const changes: Partial<OwnedEvent>[] = [
    { code: "MXY678" },
    { info: { ...event.info, ends_at: "2027-01-02T10:00:00Z" } },
    { info: { ...event.info, location: "竹林大厅" } },
    { settings: { ...event.settings, poster_id: "bd07d8e1-984d-4584-a847-2194924c0815" } },
    { announcement: "公开新安排", announcement_public: true },
    { registration_paused: true },
    { join_policy: "open" },
    { member_count: 18 },
    { status: "cancelled" },
  ];
  for (const change of changes)
    expect(invitationContentKey({ ...event, ...change }, 0)).not.toBe(key);
});

it("时间自然越过报名截止和结束时各刷新一次", () => {
  const event = published();
  const timed = {
    ...event,
    join_deadline: "2027-01-01T08:00:00Z",
    info: { ...event.info, time_pending: false, ends_at: "2027-01-01T10:00:00Z" },
  };
  const deadline = Date.parse(timed.join_deadline);
  const end = Date.parse(timed.info.ends_at);
  const key = (at: number) => invitationContentKey(timed, at);
  expect(key(deadline - 1)).not.toBe(key(deadline));
  expect(key(deadline)).toBe(key(end - 1));
  expect(key(end - 1)).not.toBe(key(end));
});

it("未满员时人数、私有公告与内部信息变化不打断预览", () => {
  const event = published();
  const updated = {
    ...event,
    info: { ...event.info },
    announcement: "仅站内通知",
    announcement_public: false,
    audience: "内部说明",
    member_count: 17,
    pending_count: 1,
    settings: { ...event.settings, entrances: { order: ["后台顺序"] } },
  };
  const key = invitationContentKey(updated, 1);
  expect(key).toBe(invitationContentKey(event, 0));
  expect(key).not.toMatch(/仅站内通知|内部说明|后台顺序/);
  expect(render(updated)).not.toMatch(/仅站内通知|内部说明|后台顺序/);
});

it("后台沿用原邀请锚点，海报旁就地看访客预览，保留二维码和换码", () => {
  const html = render(published());
  expect(html).toMatch(/发邀请<\/h2>.*关闭<\/button>.*org-poster/);
  expect(html).toContain("海报与二维码");
  expect(html).toMatch(/<button[^>]*aria-haspopup="dialog"[^>]*>看邀请页<\/button>/);
  expect(html).toContain('aria-label="邀请页预览"');
  expect(html).not.toContain('href="/e/');
  expect(html.match(/id="event-invite"/g)).toHaveLength(1);
  expect(html).toContain("复制邀请码");
  expect(html).toContain("换一个邀请码");
  expect(html).toContain('href="#event-poster"');
});

it.each(JOIN_POLICIES)("换码后的 %s 邀请只复制当前链接，群消息和发布完成页一致", (join) => {
  const buttons = vi.spyOn(copy, "CopyButton");
  const event = { ...published(join), code: "MXY678" };
  const url = origin + "/e/" + event.code;
  const html = render(event);
  const message = invitation(event, url);
  expect(html).toContain(message);
  expect(message).toContain("带一张纸来试试");
  expect(message).toContain("点这里" + joinOptions[join].button + "：" + url);
  if (join !== "roster") expect(message).toContain("限 18 人，满了可以排候补");
  expect(html).not.toMatch(/MAP234|活动原话|木叶|AB0021/);
  expect(buttons.mock.calls.map(([props]) => props)).toEqual([
    { label: "复制邀请码", value: event.code },
    { label: "复制链接", value: url },
    { label: "复制这段话", value: message },
  ]);
});

it("普通报名暂停时，复制的群消息只附查看链接，改成只限名单仍可核对", () => {
  const buttons = vi.spyOn(copy, "CopyButton");
  const event = { ...published("open"), registration_paused: true };
  const url = origin + "/e/" + event.code;
  const paused = render(event);
  const value = invitation(event, url);
  expect(value).toContain("报名暂停中，查看活动：" + url);
  expect(value).not.toMatch(/点这里|排候补/);
  expect(paused).toContain(value);
  expect(buttons.mock.calls.at(-1)?.[0]).toEqual({ label: "复制这段话", value });
  const roster = render({ ...event, join_policy: "roster" });
  expect(roster).toContain("点这里核对名单并报名：" + url);
  expect(roster).not.toMatch(/限 18 人|报名暂停中|候补/);
});

it("草稿没有邀请码，只看海报，不显示邀请或复制入口", () => {
  const { state } = install(example());
  const html = render(state.event, "草稿");
  expect(html).toContain("海报预览");
  expect(html).not.toMatch(/看邀请页|邀请页预览|海报与二维码|复制|换一个邀请码|发到微信群/);
});

it("结束后保留原海报、链接和访客预览，不再发群消息、换码或修改海报", () => {
  const html = render(published(), "已结束");
  expect(html).toContain("原邀请信息");
  expect(html).toContain("看邀请页");
  expect(html).toContain("海报与二维码");
  expect(html).toContain("复制链接");
  expect(html).not.toMatch(/换一个邀请码|发到微信群|复制这段话|修改海报背景/);
});
