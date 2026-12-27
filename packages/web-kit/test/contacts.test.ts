import { randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { readInbox } from "../src/contacts";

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
