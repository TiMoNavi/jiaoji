import { createRequire } from "node:module";
import { createElement } from "react";
import type * as ReactServer from "react-dom/server";
import { expect, it, vi } from "vitest";
import { Success } from "../src/create-event/success";
import { publishEvent } from "../src/create-event/publish";
import { action, example, install } from "./create-publish-fixture";

const next = createRequire(createRequire(import.meta.url).resolve("next/package.json"));
const { renderToStaticMarkup } = next("react-dom/server") as typeof ReactServer;

it("发布完成即显示邀请海报、直接保存和复制入口，不依赖进后台或打开弹窗", async () => {
  const form = example();
  install(form);
  const event = await publishEvent(form, action());
  vi.stubGlobal("window", { location: { origin: "https://paper.invalid" } });
  const html = renderToStaticMarkup(createElement(Success, { event }));
  expect(html).toContain("竹林纸桥的海报");
  expect(html).toContain("时间待定");
  expect(html).toContain("https://paper.invalid/e/MAP234");
  expect(html).not.toContain('href="/e/MAP234"');
  expect(html).toMatch(/<button[^>]*aria-haspopup="dialog"[^>]*>看邀请页<\/button>/);
  expect(html).toContain('aria-label="邀请页预览"');
  expect(html).toContain('href="/organizer/' + event.id + '">进后台');
  expect(html).toContain("二维码海报");
  expect(html).toMatch(/<\/dialog><button[^>]*>保存海报<\/button>/);
  expect(html).toContain("复制链接");
  expect(html).toContain("复制这段话");
  expect(html).not.toMatch(/木叶|AB0021|活动原话/);
});
