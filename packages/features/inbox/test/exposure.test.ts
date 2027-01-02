import { afterEach, expect, test, vi } from "vitest";
import type { InboxData } from "@jiaoji/web-kit/contacts";
import { mailboxLoader } from "../src/loader";
import type { Snapshot, Actions } from "../src/refresh";
import { resolveInbox } from "../src/rows";
import { matchesExposure, recheckExposure, watchExposure } from "../src/exposure";

const id = "e26371e9-56b7-453d-b232-7164f923e657";
const peer = "a96371e9-56b7-453d-b232-7164f923e657";
const event = "b96371e9-56b7-453d-b232-7164f923e657";
const contact = {
  grant_id: id,
  user_id: peer,
  name: "测试用户",
  channels: [{ kind: "email", label: "", value: "old@example.invalid" }],
};
const item = {
  id,
  status: "accepted",
  createdAt: "2026-04-12",
  avatar_url: null,
  event_id: event,
  message: "原理由",
};
const outgoing = [{ ...item, targetId: peer }];
const full = { incoming: [], outgoing, contacts: [contact] };
const empty = { incoming: [], outgoing: [], contacts: [] };
afterEach(() => vi.unstubAllGlobals());

function mailbox() {
  const list = vi.fn<Actions["list"]>().mockResolvedValueOnce(full);
  let current: Snapshot = {};
  const commit = vi.fn((next: Snapshot) => {
    current = next;
  });
  const loader = mailboxLoader(
    { list, decide: vi.fn() },
    {
      hide: () => {
        current = {};
      },
      commit,
      start: vi.fn(),
    },
  );
  return { ...loader, list, commit, result: () => current };
}

test("收到的为空，切到好友先清空，已撤销的好友和原理由不会闪回", async () => {
  const box = mailbox();
  await box.update();
  const from = resolveInbox(box.result().data!, {});
  expect(from.rows).toHaveLength(0);
  expect(box.switchTab("incoming", from)).toBe(false);
  box.list.mockResolvedValueOnce(empty);
  expect(box.switchTab("contacts", from)).toBe(true);
  expect(box.result()).toEqual({});
  await vi.waitFor(() => expect(box.result()).toEqual({ data: empty }));
  expect(box.list).toHaveBeenCalledTimes(2);
});

test("快速切换和账号切换中止前一批，迟到的联系人不能覆盖读取失败", async () => {
  const box = mailbox();
  await box.update();
  let done!: (value: InboxData) => void;
  box.list
    .mockReturnValueOnce(
      new Promise((resolve) => {
        done = resolve;
      }),
    )
    .mockRejectedValueOnce(Error("网络异常"));
  box.switchTab("contacts", { tab: "incoming" });
  box.switchTab("outgoing", { tab: "contacts" });
  expect(box.list.mock.calls[1][0]?.aborted).toBe(true);
  done(full);
  await vi.waitFor(() => expect(box.result().error).toContain("刷新收件箱"));
  expect(box.result().data).toBeUndefined();
  box.list.mockResolvedValueOnce(full);
  const task = box.update();
  box.cancel();
  await task;
  expect(box.result()).toEqual({});
  expect(box.commit).toHaveBeenCalledTimes(2);
});

test("展开详情只查当前人，拒绝更换授权、换人、跨场、渠道隐藏和撤销", async () => {
  const row = resolveInbox(full, { tab: "outgoing" }).rows[0];
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(Response.json(full));
  vi.stubGlobal("fetch", fetch);
  expect(await recheckExposure(row, "outgoing", new AbortController().signal)).toBe(true);
  expect(String(fetch.mock.calls[0][0])).toContain("/contacts/inbox?peer_id=" + peer);
  for (const data of [
    empty,
    { ...full, contacts: [{ ...contact, grant_id: event }] },
    { ...full, contacts: [{ ...contact, user_id: event }] },
    { ...full, contacts: [{ ...contact, channels: [] }] },
    { ...full, outgoing: [{ ...outgoing[0], event_id: peer }] },
    { ...full, contacts: [contact, contact] },
  ])
    expect(matchesExposure(row, "outgoing", data)).toBe(false);
});

test("来件和发件的原理由同样需要核对方向、撤回及补充", () => {
  for (const tab of ["incoming", "outgoing"] as const) {
    const request = { ...item, requesterId: peer, targetId: peer, status: "pending" };
    const data = { ...empty, [tab]: [request] };
    const row = resolveInbox(data, { tab }).rows[0];
    expect(matchesExposure(row, tab, data)).toBe(true);
    expect(matchesExposure(row, tab, empty)).toBe(false);
    expect(matchesExposure(row, tab, { ...data, [tab]: [{ ...request, message: "补充过" }] })).toBe(
      false,
    );
    expect(matchesExposure(row, tab === "incoming" ? "outgoing" : "incoming", data)).toBe(false);
  }
});

function monitor(initial: boolean) {
  let change!: (entries: { isIntersecting: boolean }[]) => void;
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: typeof change) {
        change = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("window", { innerWidth: 500, innerHeight: 800 });
  const node = {
    getBoundingClientRect: () => ({
      width: 10,
      height: 10,
      left: 5,
      top: 5,
      right: 15,
      bottom: 15,
    }),
    style: {},
    offsetHeight: 10,
  };
  const check = vi.fn<(signal: AbortSignal) => Promise<boolean>>().mockResolvedValue(true);
  const show = vi.fn();
  const stop = watchExposure(node as unknown as HTMLElement, { initial, check, show });
  return { check, show, stop, visible: (isIntersecting: boolean) => change([{ isIntersecting }]) };
}

test("首屏沿用新整批，离开视野收起，再进入只复核一次，迟到不再展示", async () => {
  const view = monitor(true);
  view.visible(true);
  expect(view.show).toHaveBeenCalledWith(true);
  expect(view.check).not.toHaveBeenCalled();
  view.visible(false);
  expect(view.show).toHaveBeenLastCalledWith();
  view.visible(true);
  view.visible(true);
  expect(view.check).toHaveBeenCalledOnce();
  view.visible(false);
  expect(view.check.mock.calls[0][0].aborted).toBe(true);
  await Promise.resolve();
  await Promise.resolve();
  expect(view.show).toHaveBeenLastCalledWith();
  view.stop();
});

test("折叠详情第一次展开也先复核，失败不显示原值，不自动反复读取", async () => {
  const view = monitor(false);
  view.check.mockRejectedValueOnce(Error("超时"));
  view.visible(true);
  expect(view.show).not.toHaveBeenCalled();
  await vi.waitFor(() => expect(view.show).toHaveBeenCalledWith(false));
  view.visible(true);
  expect(view.check).toHaveBeenCalledOnce();
  view.stop();
});
