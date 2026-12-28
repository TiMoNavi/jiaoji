import { randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { reviewPeer, type InboxData } from "@jiaoji/web-kit/contacts";
import { peerGrant, readPeerGrant } from "../src/peer-grant";

const eventId = randomUUID();
const peerId = randomUUID();
const id = randomUUID();
const accepted = {
  id,
  createdAt: "2031-03-10T02:00:00Z",
  status: "accepted",
  message: null,
  avatar_url: null,
  event_id: eventId,
};
const incoming = { ...accepted, requesterId: peerId };
const outgoing = { ...accepted, targetId: peerId };
const channels = [{ kind: "email", value: "hello@example.test", label: "" }];
const contact = { name: "许舟", user_id: peerId, grant_id: id, channels };
const inbox = { incoming: [incoming], outgoing: [], contacts: [contact] };
const result = (data: InboxData) => peerGrant(data, eventId, peerId);

afterEach(() => vi.unstubAllGlobals());

it("双方都能从同场已同意的请求看对方允许给的渠道", () => {
  expect(result(inbox)).toEqual({ id, channels });
  expect(result({ ...inbox, incoming: [], outgoing: [outgoing] })).toEqual({ id, channels });
  expect(result({ ...inbox, contacts: [{ ...contact, channels: [] }] })).toEqual({
    id,
    channels: [],
  });
});

it.each(["pending", "ignored", "revoked", "sent"])("状态为 %s 时不认原有授权", (status) => {
  expect(result({ ...inbox, incoming: [{ ...incoming, status }] })).toBeNull();
});

it("不能把另一场的同意、关系已过期的独立联系人或同名的其他人带到当前详情", () => {
  expect(peerGrant(inbox, randomUUID(), peerId)).toBeNull();
  expect(peerGrant(inbox, eventId, randomUUID())).toBeNull();
  expect(result({ ...inbox, incoming: [] })).toBeNull();
  expect(result({ ...inbox, contacts: [] })).toBeNull();
  expect(result({ ...inbox, incoming: [{ ...incoming, requesterId: randomUUID() }] })).toBeNull();
  expect(result({ ...inbox, contacts: [{ ...contact, user_id: randomUUID() }] })).toBeNull();
  expect(result({ ...inbox, contacts: [{ ...contact, grant_id: randomUUID() }] })).toBeNull();
});

it("同一授权号重复出现或双方方向不清时不显示", () => {
  expect(result({ ...inbox, incoming: [incoming, incoming] })).toBeNull();
  expect(result({ ...inbox, outgoing: [outgoing] })).toBeNull();
  expect(result({ ...inbox, contacts: [contact, contact] })).toBeNull();
});

it("只在联系接口单独查询对方，不把渠道、需要或对话内容传给推荐", async () => {
  const request = vi.fn(async (_path: string, _init: RequestInit) => Response.json(inbox));
  vi.stubGlobal("fetch", request);
  const signal = new AbortController().signal;
  expect(await readPeerGrant(eventId, peerId, signal)).toEqual({ id, channels });
  expect(await readPeerGrant(eventId, "unknown", signal)).toBeNull();
  expect(request).toHaveBeenCalledTimes(1);
  const [path, init] = request.mock.calls[0]!;
  expect(path).toBe("/api/contacts/inbox?peer_id=" + peerId);
  expect(init).toMatchObject({ method: "GET", cache: "no-store", signal: expect.any(AbortSignal) });
  expect(init.body).toBeUndefined();
});

it("联系人服务混入其他人或不认识的渠道时不展示", async () => {
  const other = { ...contact, user_id: randomUUID() };
  const unsafe = { ...contact, channels: [{ ...channels[0], kind: "private" }] };
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ ...inbox, contacts: [contact, other] }))
    .mockResolvedValueOnce(Response.json({ ...inbox, contacts: [unsafe] }));
  vi.stubGlobal("fetch", request);
  const check = () => readPeerGrant(eventId, peerId, new AbortController().signal);
  await expect(check()).rejects.toThrow();
  await expect(check()).rejects.toThrow();
});

const ref = { targetId: peerId, eventId };
const profile = {
  brief: { id: peerId, name: "许舟", tagline: "地图绘制", tags: [] },
  facts: [],
  page: {
    schemaVersion: 2,
    scope: "event:" + eventId,
    owner: { displayName: "许舟", handle: "xuzhou" },
    layout: {
      template: "manual",
      theme: { name: "default", cover: "grid", accent: "#5b3df5" },
      blocks: [],
    },
    facts: [],
    meta: { view: "event", publishedNo: 1 },
  },
};

function respond(details: unknown, mail: unknown) {
  const calls = vi.fn<typeof fetch>(async (path) =>
    Response.json(String(path).includes("/match/people/") ? details : mail),
  );
  vi.stubGlobal("fetch", calls);
  return calls;
}

it("来信只用自己的授权号复核，显示申请原话，不能把别人的推荐号带进来", async () => {
  const row = { ...incoming, status: "pending", message: "一起核对路标吗？" };
  const mail = { incoming: [row], outgoing: [], contacts: [] };
  const signal = new AbortController().signal;
  const calls = respond(profile, mail);
  const current = await reviewPeer({ ref, grantId: id }, signal);
  expect(calls.mock.calls.map(([path]) => path)).toEqual([
    "/api/match/people/" + peerId + "?event_id=" + eventId + "&grant_id=" + id,
    "/api/contacts/inbox?peer_id=" + peerId,
  ]);
  expect(current.relation).toEqual({ kind: "incoming", id, message: row.message });
  respond({ ...profile, brief: { ...profile.brief, recommendation_id: randomUUID() } }, mail);
  await expect(reviewPeer({ ref, grantId: id }, signal)).rejects.toThrow();
  respond(profile, { ...mail, incoming: [{ ...row, id: randomUUID() }] });
  await expect(reviewPeer({ ref, grantId: id }, signal)).rejects.toThrow();
});

it("已是好友读完整同场画像时不再传旧申请授权，任一处撤回都不能显示渠道", async () => {
  const options = { ref, expected: { kind: "friend" as const, id } };
  const signal = new AbortController().signal;
  const calls = respond(profile, inbox);
  expect((await reviewPeer(options, signal)).relation).toEqual({ kind: "friend", id, channels });
  expect(calls.mock.calls[0][0]).toBe("/api/match/people/" + peerId + "?event_id=" + eventId);
  respond(profile, { ...inbox, contacts: [] });
  await expect(reviewPeer(options, signal)).rejects.toThrow();
  respond({ ...profile, page: { ...profile.page, scope: "event:" + randomUUID() } }, inbox);
  await expect(reviewPeer(options, signal)).rejects.toThrow();
  respond(
    { ...profile, page: { ...profile.page, meta: { view: "draft", draftVersion: 2 } } },
    inbox,
  );
  await expect(reviewPeer(options, signal)).rejects.toThrow();
});
