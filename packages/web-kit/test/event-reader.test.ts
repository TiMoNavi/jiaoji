import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { reviewVisible } from "../src/lib/visible-review";
import { eventReader, relationChanged } from "../src/profile/event-reader";
import { readPanel } from "../src/profile/contact-access";
import type { InboxData } from "../src/contacts";

const eventId = randomUUID();
const targetId = randomUUID();
const viewer = randomUUID();
const grantId = randomUUID();
const ref = { eventId, targetId };
const entry = { ref, grantId };
const direct = "/api/match/people/" + targetId + "?event_id=" + eventId;
const original = direct + "&grant_id=" + grantId;
const page = {
  schemaVersion: 2,
  scope: "event:" + eventId,
  owner: { displayName: "虚构同学", handle: "pencil" },
  layout: { template: "manual", blocks: [] },
  facts: [],
  meta: { view: "event", publishedNo: 1 },
};
const detail = {
  brief: { id: targetId, name: "虚构同学", tagline: "绘图", tags: [] },
  facts: [],
  page,
};
const request = {
  id: grantId,
  event_id: eventId,
  createdAt: "2031-03-10T00:00:00Z",
  avatar_url: null,
  message: "聊聊画图",
  status: "pending",
};
const incoming = { ...request, requesterId: targetId, targetId: viewer };
const accepted = { ...incoming, status: "accepted" };
const friend = { grant_id: grantId, user_id: targetId, name: "虚构同学", channels: [] };
const none = { incoming: [], outgoing: [], contacts: [] };
const friends: InboxData = { ...none, incoming: [accepted], contacts: [friend] };
const arrival: InboxData = { ...none, incoming: [incoming], contacts: [] };
const outgoing: InboxData = { ...none, outgoing: [{ ...request, targetId }] };
const signal = new AbortController().signal;
const denied = () =>
  Response.json({ error: { code: "forbidden", message: "活动资格已失效" } }, { status: 403 });

function endpoints() {
  const state = { inbox: arrival, viewer, member: true, paths: [] as string[] };
  const request = vi.fn<typeof fetch>(async (url) => {
    if (url === "/api/account/me") return Response.json({ id: state.viewer });
    if (url === "/api/contacts/inbox?peer_id=" + targetId) return Response.json(state.inbox);
    state.paths.push(String(url));
    if (url === original && state.inbox === arrival) return Response.json(detail);
    if (url === direct && state.member) return Response.json(detail);
    return denied();
  });
  vi.stubGlobal("fetch", request);
  return state;
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
  vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function background(hidden: boolean) {
  Object.assign(document, { hidden });
  document.dispatchEvent(new Event("visibilitychange"));
}

it("来信同意后按本人同场身份复核，列表消失后过 30 秒和切回前台仍可读，解除后不再用原来信", async () => {
  const state = endpoints();
  const reader = eventReader(entry, viewer);
  const accept = vi.fn(() => true);
  const fail = vi.fn();
  const conceal = vi.fn();
  const cancel = reviewVisible({ read: reader.follow, accept, fail, conceal });
  await vi.advanceTimersByTimeAsync(0);
  expect(state.paths).toEqual([original]);
  state.inbox = friends;
  await vi.advanceTimersByTimeAsync(30_000);
  expect(accept).toHaveBeenLastCalledWith(
    expect.objectContaining({
      source: { ref, grantId: undefined },
      relation: { kind: "friend", id: grantId, channels: [] },
    }),
  );
  background(true);
  expect(conceal).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(state.paths).toHaveLength(2);
  background(false);
  await vi.advanceTimersByTimeAsync(0);
  state.inbox = none;
  await vi.advanceTimersByTimeAsync(30_000);
  expect(accept).toHaveBeenLastCalledWith(
    expect.objectContaining({ relation: { kind: "none" }, viewer }),
  );
  expect(state.paths).toEqual([original, direct, direct, direct]);
  expect(fail).not.toHaveBeenCalled();
  cancel();
});

it("发出的申请同意后复查同一个人和同一个授权，解除后若本人已无同场查看资格即失败", async () => {
  const state = endpoints();
  state.inbox = outgoing;
  const reader = eventReader({ ref, expected: { kind: "outgoing", id: grantId } });
  const first = await reader.follow(signal);
  expect(first.relation.kind).toBe("outgoing");
  expect(
    relationChanged(first.relation, {
      state: "friend",
      grant_id: grantId,
      peer_id: targetId,
      viewer_id: viewer,
      pub_no: 1,
      items: [],
    }),
  ).toBe(true);
  state.inbox = {
    ...friends,
    incoming: [],
    outgoing: [{ ...request, targetId, status: "accepted" }],
  };
  expect((await reader.follow(signal)).relation.kind).toBe("friend");
  state.inbox = none;
  state.member = false;
  await expect(reader.follow(signal)).rejects.toThrow("活动资格已失效");
  expect(state.paths).toEqual([direct, direct, direct]);
});

it("过期的首次来信、同名新申请或另一场的授权均不能继承当前画像", async () => {
  const state = endpoints();
  state.inbox = friends;
  const expired = eventReader(entry);
  await expect(expired.follow(signal)).rejects.toThrow();
  expect(expired.verified()).toBe(false);
  expect(state.paths).toEqual([original]);
  state.inbox = arrival;
  const opened = eventReader(entry);
  await opened.follow(signal);
  const id = randomUUID();
  state.inbox = {
    ...friends,
    incoming: [{ ...accepted, id }],
    contacts: [{ ...friend, grant_id: id }],
  };
  await expect(opened.follow(signal)).rejects.toThrow("变化");
  state.inbox = { ...friends, incoming: [{ ...accepted, event_id: randomUUID() }] };
  await expect(opened.follow(signal)).rejects.toThrow("变化");
  expect(state.paths).toEqual([original, original]);
});

it("账号变化或读取被取消时不会将旧账号原话、头像、二维码带回窗口", async () => {
  const state = endpoints();
  const opened = eventReader(entry, viewer);
  await opened.follow(signal);
  state.viewer = randomUUID();
  await expect(opened.follow(signal)).rejects.toThrow("账号");
  expect(state.paths).toEqual([original]);
  state.viewer = viewer;
  const controller = new AbortController();
  const reading = opened.follow(controller.signal);
  controller.abort();
  await expect(reading).rejects.toThrow();
  const panel = {
    state: "friend",
    grant_id: grantId,
    pub_no: 1,
    peer_id: targetId,
    viewer_id: randomUUID(),
    items: [],
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json(panel)),
  );
  await expect(
    readPanel(
      { surface: { peerId: targetId, eventId }, peer: ref, version: 1, viewer, owner: false },
      signal,
    ),
  ).rejects.toThrow("账号");
});
