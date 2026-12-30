import type { ComponentProps } from "react";
import type * as React from "react";
import { ACTIVITY_KINDS, blockDefinition, type ActivityView } from "@jiaoji/schema";
import * as creation from "@jiaoji/web-kit/creation-draft";
import { afterEach, expect, it, vi } from "vitest";
import { availableActivities } from "../src/activity-state";
import { Member, Settings } from "../src/automation";
import { loadPages } from "../src/module-pages";
import { displayOf } from "../src/module-view";
import { member, render } from "./outcome-samples";

// 让编辑框在两次静态渲染之间保留内容，公共起草与复制组件仍走自己的流程。
const editor = vi.hoisted(() => ({ bind: false, summary: "" }));
vi.mock("react", async (load) => {
  const react = await load<typeof React>();
  return {
    ...react,
    useState(initial: unknown) {
      if (!editor.bind || initial !== "") return react.useState(initial);
      editor.bind = false;
      return [editor.summary, (text: string) => (editor.summary = text)];
    },
  };
});

const kind = "field_notes";
const item = {
  kind,
  id: "river",
  version: 9,
  title: "纸桥回顾",
  open: true,
  links: {},
  config: {},
  data: {},
} as const;
const clock = { now: 100, zone: member.timeZone, draft: false, ended: false };
function props() {
  return {
    activity: item,
    items: [item],
    eventId: member.eventId,
    clock,
    busy: false,
    create: vi.fn(),
    select: vi.fn(),
    run: vi.fn(),
  } satisfies ComponentProps<typeof Settings>;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("只加载管理页，兼任参加者也不会从活动切换器或直达链接进入", async () => {
  const pages = await loadPages(kind);
  expect(pages.Settings).toBe(Settings);
  expect(pages.Member).toBe(Member);
  expect(render(<pages.Member activity={item} {...member} organizer />)).toBe("");
  expect(displayOf(kind).brief(item)).toContain("仅主办方");
  expect(availableActivities([item])).toEqual([]);
  expect(availableActivities([item], kind, item.id)).toEqual([]);
  for (const other of ACTIVITY_KINDS) {
    const definition = blockDefinition(other);
    if (definition.engine === "automation") continue;
    expect(definition.pages).toContain("member");
    const view = { ...item, kind: other } as ActivityView;
    expect(availableActivities([item, view])).toEqual([view]);
  }
});

it("关闭、活动草稿和活动结束时不出现输入框或起草按钮，仍说明权限及限额", () => {
  const inputs = props();
  for (const scenario of [
    { activity: { ...item, open: false } },
    { clock: { ...clock, draft: true } },
    { clock: { ...clock, ended: true } },
  ]) {
    const html = render(<Settings {...inputs} {...scenario} />);
    expect(html).not.toMatch(/<textarea|<button|creation-panel/);
    expect(html).toContain("仅主办方");
    expect(html).toMatch(/0\.50 元.*0\.10 元.*重试/);
    expect(html).toContain('role="status"');
  }
});

it("真实起草面板只填本次笔记，绑定场次、板块、类型和版本，初始无复制或发布按钮", () => {
  const panel = vi.spyOn(creation, "CreationPanel");
  const html = render(<Settings {...props()} />);
  expect(panel.mock.calls[0]?.[0]).toMatchObject({
    host: "automation",
    scope: {
      eventId: member.eventId,
      activityId: item.id,
      version: item.version,
      draftId: item.kind,
    },
    accept: "确认采用",
    current: { summary: "" },
  });
  expect(html).toContain("我的总结");
  expect(html).toContain("只用这里的笔记");
  expect(html).toContain("起草");
  expect(html).not.toMatch(/参考我已发布|队伍|复制总结|>发布|>保存/);
});

it("确认后把建议放入本机可复制文本，既不自动写剪贴板也不发起写入", () => {
  const inputs = props();
  const panel = vi.spyOn(creation, "CreationPanel");
  const send = vi.fn();
  const writeText = vi.fn();
  vi.stubGlobal("fetch", send);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  function show() {
    editor.bind = true;
    return render(<Settings {...inputs} />);
  }
  expect(show()).not.toContain("复制总结");
  panel.mock.calls[0]![0].apply({ summary: "大家一起搭纸桥。" }, false, "host");
  const html = show();
  expect(html).toContain("大家一起搭纸桥。");
  expect(html).toContain("复制总结");
  for (const action of [inputs.run, inputs.create, writeText, send])
    expect(action).not.toHaveBeenCalled();
});
