import { randomUUID } from "node:crypto";
import type * as React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ProfileData, type ProfileContactSection } from "@jiaoji/schema";
import type { LiveContact } from "@jiaoji/blocks";
import { ContactPaper } from "../src/profile/contact-paper";
import type { useContactFlow } from "../src/profile/contact-flow";

// 保留这张纸面中的状态和布局副作用，单步控制确认申请、点击和推荐来源切换的先后。
const hooks = vi.hoisted(() => ({
  state: [] as unknown[],
  index: 0,
  effects: new Map<number, { deps?: unknown[]; stop?: () => void }>(),
}));
vi.mock("react", async (load) => ({
  ...(await load<typeof React>()),
  useState: (initial: unknown) => {
    const slot = hooks.index++;
    if (!(slot in hooks.state)) hooks.state[slot] = initial;
    return [
      hooks.state[slot],
      (next: unknown) => {
        hooks.state[slot] = typeof next === "function" ? next(hooks.state[slot]) : next;
      },
    ];
  },
  useRef: (initial: unknown) => (hooks.state[hooks.index++] ??= { current: initial }),
  useEffectEvent: (callback: unknown) => callback,
  useEffect: () => {},
  useLayoutEffect: (start: () => void | (() => void), deps?: unknown[]) => {
    const slot = hooks.index++;
    const old = hooks.effects.get(slot);
    if (old && deps && deps.every((value, index) => Object.is(value, old.deps?.[index]))) return;
    old?.stop?.();
    hooks.effects.set(slot, { deps, stop: start() || undefined });
  },
}));

const eventId = randomUUID(),
  targetId = randomUUID(),
  viewer = randomUUID(),
  recommendationId = randomUUID();
const profile = ProfileData.parse({
  schemaVersion: 2,
  owner: { displayName: "地图同学", handle: "pencil" },
  layout: { template: "manual", blocks: [] },
  meta: { view: "event", publishedNo: 3 },
  facts: [],
});
const sent: ProfileContactSection = {
  state: "outgoing",
  event_id: eventId,
  viewer_id: viewer,
  peer_id: targetId,
  grant_id: randomUUID(),
  pub_no: 3,
  items: [{ kind: "email" }, { kind: "wechat" }],
};
const available: ProfileContactSection = { ...sent, state: "available", grant_id: undefined };
let reply: ProfileContactSection;
const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json(reply));
beforeEach(() => {
  vi.useFakeTimers();
  reply = available;
  vi.stubGlobal("window", Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
  vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false }));
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("fetch", fetch);
});
afterEach(() => {
  for (const effect of hooks.effects.values()) effect.stop?.();
  hooks.effects.clear();
  hooks.state = [];
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  vi.useRealTimers();
});

function render(source?: string, position?: { top: number }) {
  hooks.index = 0;
  const element = ContactPaper({
    surface: { eventId, peerId: targetId },
    viewer,
    profile,
    peer: { eventId, targetId, recommendationId: source },
    children: source ? "为什么推荐地图同学" : undefined,
    position,
  });
  const [sheet, footer] = element.type(element.props).props.children;
  const contact: LiveContact = sheet.props.children[0].props.liveContact;
  const flow: ReturnType<typeof useContactFlow> = footer.props.flow;
  return { contact, flow, sheet };
}

function deferResize() {
  let resize!: () => void;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(check: () => void) {
        resize = check;
      }
      observe() {}
      disconnect() {}
    },
  );
  return () => resize();
}

function publicView() {
  hooks.index = 0;
  const element = ContactPaper({ surface: { handle: "pencil" }, profile });
  const [sheet, footer] = element.type(element.props).props.children;
  return { sheet, jump: footer.props.jump, state: footer.props.flow.panel?.state };
}

// 公开页的工具栏和底栏都在滚动区内，短页由弹性布局填满一屏。
function publicPane(content: number, padding: number) {
  const resize = deferResize();
  let top = 0,
    bar = 191;
  const pane = Object.assign(new EventTarget(), {
    clientHeight: 844,
    getBoundingClientRect: () => ({ top: 0 }),
  });
  const spacer = {
    style: { height: "" },
    getBoundingClientRect: () => ({ top: content - top }),
  };
  const extra = () => parseInt(spacer.style.height) || 0;
  const height = () => Math.max(pane.clientHeight, content + bar + extra()) + padding;
  const max = () => height() - pane.clientHeight;
  Object.defineProperties(pane, {
    scrollHeight: { get: height },
    scrollTop: {
      get: () => top,
      set: (value: number) => {
        top = Math.min(value, max());
      },
    },
  });
  vi.stubGlobal("getComputedStyle", () => ({ paddingBottom: padding + "px" }));
  const scroll = (value: number) => {
    Object.assign(pane, { scrollTop: value });
    pane.dispatchEvent(new Event("scroll"));
  };
  const accept = () => {
    bar = 73;
    top = Math.min(top, max());
  };
  const footer = { getBoundingClientRect: () => ({ height: bar }) };
  return { pane, spacer, footer, scroll, max, extra, top: () => top, accept, resize };
}

async function receive(content: number, padding: number) {
  const paper = publicPane(content, padding);
  const { pane, footer, spacer } = paper;
  const contact = {
    focus: vi.fn(),
    scrollIntoView: vi.fn(() => Object.assign(pane, { scrollTop: paper.max() })),
  };
  reply = { ...sent, state: "incoming" };
  const { sheet } = publicView();
  sheet.props.ref.current = {
    closest: (selector: string) => (selector === ".paper-public" ? pane : null),
    children: [{}, spacer],
    previousElementSibling: {},
    nextElementSibling: footer,
    querySelector: () => contact,
  };
  const ref = sheet.props.children.at(-1)?.props?.ref;
  if (ref) ref.current = spacer;
  await vi.advanceTimersByTimeAsync(0);
  expect(publicView().state).toBe("incoming");
  paper.scroll(paper.max());
  reply = { ...sent, state: "friend" };
  await vi.advanceTimersByTimeAsync(1500);
  return { ...paper, contact };
}

it.each([0, 72])(
  "公开页底部内边距 %spx，同意后原位可读、回滚收掉余量，跳到联系栏不会被拉回",
  async (padding) => {
    const page = await receive(1038, padding);
    expect(page.top()).toBe(385 + padding);
    page.accept();
    expect(page.top()).toBe(267 + padding);
    const friend = publicView();
    expect(friend.state).toBe("friend");
    expect(page.top()).toBe(385 + padding);
    expect(page.extra()).toBe(118);
    page.scroll(328 + padding);
    expect(page.extra()).toBe(61);
    page.scroll(0);
    expect(page.extra()).toBe(0);
    friend.jump();
    page.resize();
    expect(page.contact.focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(page.top()).toBe(267 + padding);
  },
);

it.each([600, 672])("公开页短文档 %spx 收起理由后即使不足一屏也保留原位置", async (content) => {
  const page = await receive(content, 0);
  const before = page.top();
  page.accept();
  expect(page.max()).toBe(0);
  publicView();
  expect(page.top()).toBe(before);
  expect(page.max()).toBe(before);
  page.scroll(0);
  expect(page.extra()).toBe(0);
});

// 390px 视口的实测纸面。详情移除时浏览器先将滚动位置夹在新的文末，再派发 scroll。
function mobilePaper() {
  deferResize();
  const position = { top: 0 };
  const { sheet } = render(recommendationId, position);
  let naturalHeight = 938,
    top = 0;
  const spacer = {
    style: { height: "" },
    getBoundingClientRect: () => ({ top: naturalHeight - top }),
  };
  const pane = Object.assign(new EventTarget(), {
    children: [{}, {}, spacer],
    clientHeight: 687,
    getBoundingClientRect: () => ({ top: 0 }),
  });
  const height = () => naturalHeight + (parseInt(spacer.style.height) || 0);
  Object.defineProperties(pane, {
    scrollHeight: { get: height },
    scrollTop: {
      get: () => top,
      set: (value: number) => {
        top = Math.min(value, height() - pane.clientHeight);
      },
    },
  });
  sheet.props.ref.current = pane;
  sheet.props.children.at(-1).props.ref.current = spacer;
  function drop(size: number) {
    pane.children.splice(1, 1);
    naturalHeight -= size;
    top = Math.min(top, height() - pane.clientHeight);
  }
  return { position, pane, spacer, drop, title: () => 743 - top };
}

async function readingAfterSend() {
  const paper = mobilePaper();
  const { position, pane, title } = paper;
  await vi.advanceTimersByTimeAsync(0);
  render(recommendationId, position);
  Object.assign(pane, { scrollTop: 251 });
  pane.dispatchEvent(new Event("scroll"));
  reply = sent;
  await vi.advanceTimersByTimeAsync(1500);
  render(recommendationId, position).contact.links[0].choose!();
  expect(render(recommendationId, position).flow.mode).toBe("hint");
  expect(title()).toBe(492);
  return paper;
}

it("首个已申请入口打开提示后移除推荐理由，布局阶段即恢复标题位置，不等尺寸通知", async () => {
  const { drop, title, position, spacer } = await readingAfterSend();
  drop(63);
  expect(title()).toBe(555);
  const current = render(undefined, position);
  expect(current.flow.mode).toBe("hint");
  expect(title()).toBe(492);
  expect(spacer.style.height).toBe("63px");
  current.flow.show();
  expect(render(undefined, position).flow.mode).toBeUndefined();
  expect(title()).toBe(492);
});

it("详情缩短后先收到文末自动回退的滚动事件也不丢位置，读者主动上滚仍可回收余量", async () => {
  const { drop, title, position, pane, spacer } = await readingAfterSend();
  drop(116);
  pane.dispatchEvent(new Event("scroll"));
  expect(position.top).toBe(251);
  expect(title()).toBe(492);
  expect(spacer.style.height).toBe("116px");
  render(undefined, position);
  Object.assign(pane, { scrollTop: 102 });
  pane.dispatchEvent(new Event("scroll"));
  expect(position.top).toBe(102);
  expect(spacer.style.height).toBe("");
});

async function submit() {
  render(recommendationId);
  await vi.advanceTimersByTimeAsync(0);
  expect(render(recommendationId).flow.panel?.state).toBe("available");
  reply = sent;
  await vi.advanceTimersByTimeAsync(1500);
  const submitted = render(recommendationId);
  expect(submitted.flow.panel?.state).toBe("outgoing");
  return submitted.contact.links[0].choose!;
}

it("已申请按钮出现后立即点遮挡文字，推荐来源随后退出也不能冲掉提示", async () => {
  const hint = await submit();
  hint();
  expect(render(recommendationId).flow.mode).toBe("hint");
  expect(render().flow.mode).toBe("hint");
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("同一人同一场同一授权改为直接读取时，已申请的遮挡入口仍能操作", async () => {
  await submit();
  render().contact.links[0].choose!();
  expect(render().flow.mode).toBe("hint");
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("申请被撤回或换了编号时原提示立即收起，旧点击回调不能打开下一份申请", async () => {
  const old = await submit();
  old();
  expect(render().flow.mode).toBe("hint");
  reply = { ...sent, grant_id: randomUUID() };
  await vi.advanceTimersByTimeAsync(1500);
  old();
  const newer = render();
  expect(newer.flow.mode).toBeUndefined();
  newer.contact.links[0].choose!();
  expect(render().flow.mode).toBe("hint");
  reply = available;
  await vi.advanceTimersByTimeAsync(1500);
  newer.contact.links[0].choose!();
  expect(render().flow.mode).toBeUndefined();
});

it("读者变化和访问被拒不能继承已申请提示或操作", async () => {
  const old = await submit();
  old();
  expect(render().flow.mode).toBe("hint");
  reply = { ...sent, viewer_id: randomUUID() };
  await vi.advanceTimersByTimeAsync(1500);
  old();
  expect(render().flow.mode).toBeUndefined();
  expect(render().flow.panel).toBeUndefined();
  expect(render().contact.links).toEqual([]);
});
