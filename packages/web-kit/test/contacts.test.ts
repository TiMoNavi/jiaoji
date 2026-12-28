import { randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { readInbox, paperChannels, relationship } from "../src/contacts";

afterEach(() => vi.unstubAllGlobals());
const id = randomUUID();
const data = {
  incoming: [{ requesterId: id }],
  outgoing: [{ targetId: id }],
  contacts: [{ user_id: id }],
};

it("指定对方的读取只接受同一个人的往来和授权，坏编号不能退回全量", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(data));
  vi.stubGlobal("fetch", request);
  await expect(readInbox(undefined, id)).resolves.toEqual(data);
  expect(request.mock.calls[0]![0]).toBe("/api/contacts/inbox?peer_id=" + id);
  await expect(readInbox(undefined, "")).rejects.toThrow("重新选择");
  expect(request).toHaveBeenCalledOnce();
  for (const key of ["incoming", "outgoing", "contacts"]) {
    request.mockResolvedValueOnce(Response.json({ ...data, [key]: [{}] }));
    await expect(readInbox(undefined, id)).rejects.toThrow("重新打开");
  }
});
it("读取全量收件箱仍核对三个列表，不把缺项当空列表", async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ incoming: [], outgoing: [] }));
  vi.stubGlobal("fetch", request);
  await expect(readInbox()).rejects.toThrow("刷新");
  expect(request.mock.calls[0]![0]).toBe("/api/contacts/inbox");
});

const source = { eventId: randomUUID(), targetId: id };
const request = {
  id: randomUUID(),
  event_id: source.eventId,
  requesterId: id,
  status: "pending",
  message: "想讨论步行路线",
  createdAt: "2026-12-27",
  avatar_url: null,
};
it("仅在同场、同一条来信下交付原理由，不把其它场次或重复记录当成本场邀请", () => {
  const data = { incoming: [request], outgoing: [], contacts: [] };
  expect(relationship(data, source)).toEqual({
    kind: "incoming",
    id: request.id,
    message: request.message,
  });
  expect(relationship(data, { ...source, eventId: randomUUID() })).toMatchObject({
    kind: "elsewhere",
    tab: "incoming",
  });
  expect(() => relationship({ ...data, incoming: [request, request] }, source)).toThrow();
});
it("好友渠道用于纸面时转换微信类型，重复授权和身份不符时不展示", () => {
  const contact = {
    grant_id: request.id,
    user_id: id,
    name: "测试",
    channels: [{ kind: "wechat_id", label: "测试", value: "fictional" }],
  };
  const data = {
    incoming: [{ ...request, status: "accepted" }],
    outgoing: [],
    contacts: [contact],
  };
  const fresh = relationship(data, source);
  expect(fresh.kind).toBe("friend");
  if (fresh.kind === "friend")
    expect(paperChannels(fresh)).toEqual([
      { kind: "wechat", label: "测试", value: "fictional", id: request.id + "-0" },
    ]);
  expect(() => relationship({ ...data, contacts: [contact, contact] }, source)).toThrow();
  expect(() =>
    relationship(
      { ...data, incoming: [{ ...request, status: "accepted", requesterId: randomUUID() }] },
      source,
    ),
  ).toThrow();
  expect(relationship({ ...data, contacts: [] }, source)).toEqual({ kind: "none" });
});
