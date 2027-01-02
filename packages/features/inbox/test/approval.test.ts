import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { InboxData } from "@jiaoji/web-kit/contacts";
import { mailboxLoader } from "../src/loader";
import { resolveInbox } from "../src/rows";

const id = "e26371e9-56b7-453d-b232-7164f923e657";
const peer = "a96371e9-56b7-453d-b232-7164f923e657";
const event_id = "b96371e9-56b7-453d-b232-7164f923e657";
const change = { id, decision: "accepted" } as const;
const item = {
  id,
  requesterId: peer,
  event_id,
  status: "pending",
  message: "初次见面",
  createdAt: "2026-04-12",
  avatar_url: null,
};
const pending = Array.from({ length: 19 }, (_, i) => ({
  ...item,
  id: "b96371e9-56b7-453d-b232-7164f923e6" + String(i).padStart(2, "0"),
}));
const data = { incoming: [item, ...pending], outgoing: [], contacts: [] };
const accepted = { ...item, status: "accepted" };
const contact = { grant_id: id, user_id: peer, name: "虚构成员", channels: [] };
const approved = { incoming: [accepted, ...pending], outgoing: [], contacts: [contact] };
const source = resolveInbox(data, {}).rows[0];

beforeEach(() => {
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false }));
});
afterEach(() => vi.unstubAllGlobals());

function mailbox(reply: InboxData = approved) {
  const list = vi.fn(async () => reply);
  const decide = vi.fn(async () => {});
  const hooks = { hide: vi.fn(), start: vi.fn(), commit: vi.fn() };
  return mailboxLoader({ list, decide }, hooks);
}

test("固定申请和重排到最后的同意结果均按申请号仅定位一次，自动滚动不算新操作", async () => {
  for (const grantId of [id, undefined]) {
    const box = mailbox();
    const result = box.update(change, source);
    window.dispatchEvent(new Event("scroll"));
    const snapshot = (await result)!;
    const view = resolveInbox(snapshot.data!, { grantId, tab: "incoming" });
    expect(view.pending).toBe(19);
    const index = view.rows.findIndex((row) => row.id === snapshot.approval?.id);
    expect(index).toBe(grantId ? 0 : 19);
    expect(view.rows[index].state).toBe("connected");
    const node = { scrollIntoView: vi.fn() } as unknown as HTMLElement;
    snapshot.approval?.reveal(null);
    snapshot.approval?.reveal(node);
    snapshot.approval?.reveal(node);
    expect(node.scrollIntoView).toHaveBeenCalledExactlyOnceWith({
      block: "start",
      behavior: "instant",
    });
    expect((await box.update())?.approval).toBeUndefined();
  }
});

test("同意等待中用户主动操作或离开窗口，不抢走后来看的内容", async () => {
  for (const type of ["pointerdown", "keydown", "wheel", "touchmove", "blur"]) {
    const result = mailbox().update(change, source);
    window.dispatchEvent(new Event(type));
    const snapshot = await result;
    expect(snapshot?.notice).toContain("已同意");
    expect(snapshot?.approval).toBeUndefined();
  }
});

test("对方、活动、申请、授权有变化或仍未同意都不定位", async () => {
  for (const reply of [
    data,
    { ...approved, contacts: [] },
    { ...approved, contacts: [contact, contact] },
    { ...approved, incoming: [{ ...accepted, event_id: peer }] },
    {
      ...approved,
      incoming: [{ ...accepted, requesterId: event_id }],
      contacts: [{ ...contact, user_id: event_id }],
    },
    { ...approved, incoming: [{ ...accepted, id: event_id }] },
  ])
    expect((await mailbox(reply).update(change, source))?.approval).toBeUndefined();
});
