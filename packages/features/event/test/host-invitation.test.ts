import { createRequire } from "node:module";
import { createElement } from "react";
import type * as ReactServer from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { JOIN_POLICIES, joinOptions, type JoinPolicy, type OwnedEvent } from "@jiaoji/schema";
import * as copy from "@jiaoji/web-kit/event/copy-button";
import { invitation } from "../src/create-event/success";
import { Invitation } from "../src/manage/communication";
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

function render(event: OwnedEvent, stage: Stage = "未开始") {
  vi.stubGlobal("window", { location: { origin, hash } });
  return renderToStaticMarkup(
    createElement(Invitation, {
      event,
      stage,
      ended: stage === "已结束" || stage === "已取消",
      pending: false,
      route: { ...destination(hash), close: vi.fn() },
      onChange: vi.fn(),
    }),
  );
}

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
