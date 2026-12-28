import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { DiscoveryPerson } from "@jiaoji/schema";
import { applicationPanel, interestFailed, sent } from "../src/swipe/result";
import { canEdit } from "../src/swipe/compose";
import { leavingCurrentCard, visibleCards } from "../src/discover/hand";
import { advance, initialDeck, restore } from "../src/discover/deck-state";

function person(display_name: string): DiscoveryPerson {
  return {
    id: randomUUID(),
    display_name,
    kind: "help",
    reason: "会做手环电源板",
    recommendation_id: randomUUID(),
  };
}

const first = person("乔木");
const second = person("知遥");
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const event = randomUUID();
const route = { event, via: "discover" as const };
const grant = randomUUID();

it("右滑只选择申请对象，关闭、切换和计时结束都不会发送，也不会从原卡离开", () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  const cards = [first, second];
  const before = visibleCards(route, cards, []);
  const original = applicationPanel(first);
  expect(original).toEqual({ person: first });
  vi.advanceTimersByTime(4_001);
  expect(visibleCards(route, cards, [])).toEqual(before);
  expect(applicationPanel(first)).toEqual(original);
  expect(applicationPanel(second)).toEqual({ person: second });
  vi.advanceTimersByTime(30_000);
  expect(fetcher).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it("收到申请或已有好友关系就不再写一份，原申请只能补一句", () => {
  const incoming = { kind: "incoming" as const, id: grant, message: "想一起看路线" };
  const outgoing = { kind: "outgoing" as const, id: grant, supplemented: false };
  expect(canEdit({ kind: "none" })).toBe(true);
  expect(canEdit(incoming)).toBe(false);
  expect(canEdit({ kind: "friend", id: grant, channels: [] })).toBe(false);
  expect(canEdit(outgoing)).toBe(false);
  expect(canEdit(outgoing, grant)).toBe(true);
  expect(canEdit({ ...outgoing, supplemented: true }, grant)).toBe(false);
  expect(canEdit(outgoing, randomUUID())).toBe(false);
  expect(canEdit({ kind: "none" }, undefined, grant)).toBe(false);
});

const mail = {
  incoming: new Map([[first.id, grant]]),
  outgoing: new Map<string, string>(),
  connected: new Set<string>(),
};
it("本批没有来信人也能看到申请，不伪造推荐编号；左滑只暂放，撤回可恢复", () => {
  const before = visibleCards(route, [second], [], mail);
  expect(before).toMatchObject({
    arrival: { id: first.id, grantId: grant },
    remaining: 2,
    total: 2,
  });
  expect(before.person).toBeUndefined();
  expect(visibleCards(route, [], [], mail).arrival).toEqual(before.arrival);
  const skip = advance(initialDeck, first.id, "defer");
  expect(visibleCards(route, [second], skip.seen, mail).person).toBe(second);
  expect(visibleCards(route, [second], restore(skip, first.id).seen, mail)).toEqual(before);
});

it("队伍和显式筛选不混入批外来件，有匹配时只出现一回", () => {
  for (const scope of [
    { via: "team" as const },
    { direction: "interest" },
    { checkedIn: true as const },
    { unteamed: true as const },
  ]) {
    const filtered = { ...route, ...scope };
    expect(visibleCards(filtered, [second], [], mail).arrival).toBeUndefined();
    expect(visibleCards(filtered, [first, second], [], mail)).toMatchObject({
      arrival: { id: first.id },
      remaining: 2,
    });
  }
  expect(visibleCards({ ...route, kind: "task" }, [first], [], mail).arrival).toBeUndefined();
});

it("成为好友和已发出申请的成员都从待刷卡片排除", () => {
  const filtered = {
    incoming: new Map<string, string>(),
    outgoing: new Map([[first.id, grant]]),
    connected: new Set([second.id]),
  };
  expect(visibleCards(route, [first, second], [], filtered)).toMatchObject({
    remaining: 0,
    arrival: undefined,
    person: undefined,
  });
});

it("兴趣反馈只更新同一条申请的提示，保留补一句，不覆盖后来的结果", () => {
  const receipt = {
    id: grant,
    already_sent: false,
    status: "pending" as const,
    text: "申请已发送",
    href: "/inbox?grant_id=" + grant,
  };
  const original = sent(first, receipt);
  const issue = interestFailed(original, grant);
  expect(issue).toMatchObject({
    problem: true,
    text: expect.stringContaining("兴趣未能记下"),
    href: receipt.href,
    action: { label: "补一句", panel: { person: first, appendId: grant } },
  });
  const id = randomUUID();
  const newer = sent(second, { ...receipt, id, href: "/inbox?grant_id=" + id });
  expect(interestFailed(newer, grant)).toBe(newer);
  const samePerson = sent(first, { ...receipt, id });
  expect(interestFailed(samePerson, grant)).toBe(samePerson);
  expect(interestFailed(undefined, grant)).toBeUndefined();
  const approved = sent(first, { ...receipt, status: "accepted" });
  expect(interestFailed(approved, grant)).toBe(approved);
});

it("成功动画只给当前人，刷新插入的来件和接替的推荐保持原位", () => {
  const before = visibleCards(route, [second], []);
  expect(leavingCurrentCard(before, second.id)).toBe(true);
  const arrived = visibleCards(route, [second], [], mail);
  expect(leavingCurrentCard(arrived, second.id)).toBe(false);
  expect(leavingCurrentCard(arrived, first.id)).toBe(true);
  expect(leavingCurrentCard(before, first.id)).toBe(false);
  expect(leavingCurrentCard(visibleCards(route, [], []), second.id)).toBe(false);
  expect(leavingCurrentCard(visibleCards(route, [], []))).toBe(false);
});
