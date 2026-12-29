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
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
}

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
