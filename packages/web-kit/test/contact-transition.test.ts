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

function render(source?: string) {
  hooks.index = 0;
  const element = ContactPaper({
    surface: { eventId, peerId: targetId },
    viewer,
    profile,
    peer: { eventId, targetId, recommendationId: source },
  });
  const [sheet, footer] = element.type(element.props).props.children;
  const contact: LiveContact = sheet.props.children[0].props.liveContact;
  const flow: ReturnType<typeof useContactFlow> = footer.props.flow;
  return { contact, flow };
}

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
