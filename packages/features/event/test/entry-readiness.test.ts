import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { createElement } from "react";
import type * as ReactServer from "react-dom/server";
import { expect, it, vi } from "vitest";
import {
  EMPTY_EVENT_INFO,
  OwnedEvent,
  resolveEventSettings,
  widgetIds,
  type ActivityPresetIssue,
} from "@jiaoji/schema";
import { Entries } from "../src/manage/entries";
import { entryKey, gridChoices, moveEntry } from "../src/manage/entries-model";
import { Preparation } from "../src/manage/overview";
import { activityList, pendingTasks, type Setup } from "../src/manage/overview-model";

const next = createRequire(createRequire(import.meta.url).resolve("next/package.json"));
const { renderToStaticMarkup } = next("react-dom/server") as typeof ReactServer;
const event = OwnedEvent.parse({
  id: randomUUID(),
  status: "published",
  code: null,
  kind: "custom",
  audience: "",
  join_policy: "open",
  people_visibility: "members",
  registration_paused: false,
  join_deadline: null,
  announcement: "",
  settings: resolveEventSettings({ entrances: { removed: [...widgetIds] } }),
  info: { ...EMPTY_EVENT_INFO, title: "社区手作节" },
  member_count: 8,
  pending_count: 0,
  is_owner: true,
});
const source = { kind: "tasks" as const, title: "集章", id: randomUUID(), open: true, links: {} };
const paused = { ...source, id: randomUUID(), open: false, configured: true };
const blocked = {
  kind: "lottery" as const,
  id: randomUUID(),
  title: "幸运签",
  links: { completions: source.id },
  open: true,
  configured: false,
};
const visible = {
  ...blocked,
  id: randomUUID(),
  links: { completions: paused.id },
  configured: true,
};
function advice(item: Setup["activities"][number], message: string): ActivityPresetIssue {
  return { activity_id: item.id, kind: item.kind, field: "links", message };
}
const reminder = "请检查关联的集章安排。";
const setup: Setup = {
  template_id: "custom",
  state: "ready",
  created: true,
  activities: [paused, { ...source, configured: false }, blocked, visible],
  issues: [advice(source, "请添加任务。"), advice(blocked, reminder), advice(visible, reminder)],
};

function renderEntries(data: Setup) {
  return renderToStaticMarkup(
    createElement(Entries, {
      event,
      activities: data.activities,
      setup: { data },
      onChange: vi.fn(),
    }),
  );
}

it("首页和入口排序只统计实际可见的实例，未配的仍可排，已关闭的仍可编辑", () => {
  const active = activityList(setup, event).filter((entry) => entry.active);
  expect(active).toEqual([{ label: "抽奖", link: "#event-activity-" + visible.id, active: true }]);
  const choices = gridChoices(event.settings, setup.activities);
  expect(choices.filter((item) => item.open).map(entryKey)).toEqual([visible.id]);
  expect(moveEntry(choices, 2, 0)).toEqual([blocked.id, paused.id, source.id, visible.id]);
  const html = renderEntries(setup);
  expect(html).toContain("1 个已开放");
  expect(html).toContain("时间、会场和身份");
  expect(html).toContain("打卡任务 · 未开放");
  expect(html).toContain("抽奖 · 待设置，参加者暂时看不到");
  expect(html).toContain("抽奖 · 已开放");
});

it("同一句建议按实例分别处理，隐藏的说明原因，可见的保留建议和编辑链接", () => {
  const [task, hidden, open] = pendingTasks(setup);
  expect(task.href).toBe("#event-activity-" + source.id);
  expect(hidden).toMatchObject({
    caption: "幸运签 · 1",
    message: "参加者暂时看不到。" + reminder,
    href: "#event-activity-" + blocked.id,
  });
  expect(open).toMatchObject({
    caption: "幸运签 · 2",
    message: reminder,
    href: "#event-activity-" + visible.id,
  });
});

it("开场后仍能补设置，提示不再说开始前，结束标点不重复", () => {
  const view = (stage: "未开始" | "进行中") =>
    renderToStaticMarkup(createElement(Preparation, { stage, setup: { data: setup } }));
  const before = view("未开始");
  expect(before).toContain("开始前可以准备");
  expect(before).toContain("不做也能办");
  expect(before).not.toContain("。，");
  const live = view("进行中");
  expect(live).not.toContain("开始前");
  expect(live).toContain("现场还可以补充");
  for (const item of [source, blocked, visible]) {
    expect(live).toContain('href="#event-activity-' + item.id + '"');
  }
});

it("缺少提示时仍按配置标记，旧摘要才退回现有建议", () => {
  const current = { ...setup, activities: [blocked], issues: [] };
  expect(activityList(current, event).some((row) => row.active)).toBe(false);
  expect(pendingTasks(current)[0]?.message).toContain("关联板块");
  expect(renderEntries(current)).toContain("0 个已开放");
  const old = { ...setup, activities: [source], issues: [advice(source, "请添加任务")] };
  expect(activityList(old, event).some((row) => row.active)).toBe(false);
  expect(pendingTasks(old)[0]?.message).toBe("请添加任务");
  expect(renderEntries(old)).toContain("0 个已开放");
  expect(renderEntries(old)).toContain("请核对设置");
  const complete = { ...old, issues: [] };
  expect(activityList(complete, event).some((row) => row.active)).toBe(true);
  expect(renderEntries(complete)).toContain("1 个已开放");
  expect(pendingTasks(complete)).toEqual([]);
});

it("同时缺配置且来源关闭时保留两条建议，只标一次隐藏", () => {
  const data = {
    ...setup,
    activities: [blocked],
    issues: [advice(blocked, "请增加奖品。"), advice(blocked, reminder)],
  };
  expect(pendingTasks(data).map((row) => row.message)).toEqual([
    "参加者暂时看不到。请增加奖品。 " + reminder,
  ]);
});
