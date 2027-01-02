import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { people } from "@jiaoji/web-kit/lib/people";
import { lanes, StoryCard, StoryPreview } from "../components/sections/hero-stories";
import { RoleLabel } from "../components/sections/role-label";

it("同一行的示例各不相同，活动卡仅作装饰且不需要图片", () => {
  for (const { items, compact } of lanes) {
    const titles = new Set<string>();
    const icons = new Set();
    for (const story of items) {
      const html = renderToStaticMarkup(createElement(StoryCard, { story, compact }));
      expect(html).toContain(story.title);
      expect(html.includes(story.detail)).toBe(!compact);
      expect(html).not.toMatch(/<img|<a |<button|tabindex/i);
      expect(html).toContain('aria-hidden="true"');
      titles.add(story.title);
      icons.add(story.icon);
    }
    expect(titles.size).toBe(items.length);
    expect(icons.size).toBe(items.length);
  }
});

it("静态说明标明场景为示例，触屏和键盘都能继续看同场伙伴", () => {
  const html = renderToStaticMarkup(createElement(StoryPreview));
  expect(html).toContain("活动场景示例");
  expect(html).toContain("黑客松");
  expect(html).toContain("论坛");
  expect(html).toContain("读书会");
  expect(html).toContain('href="#people"');
  expect(html).not.toMatch(/<img|悬停|鼠标|tabindex/i);
});

it("示例人物的职责以文字呈现，旁边仅显示装饰图标", () => {
  for (const { role } of people) {
    const html = renderToStaticMarkup(createElement(RoleLabel, { role }));
    expect(html).toContain(role);
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toMatch(/<img|role="img"/);
  }
});
