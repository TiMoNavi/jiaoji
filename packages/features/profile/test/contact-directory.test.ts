import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { contactCount, watchDirectory } from "../src/home/channels";
import { saveTextContact } from "../src/home/add-contact";
import { PreviewAccount } from "../src/preview-account";
const id = randomUUID();
const codes = {
  user_id: id,
  items: [{ kind: "wechat", audience: "owner", revision: "old", legacy: true }],
};
const input = {
  kind: "email",
  label: "",
  value: "sample@example.test",
  audience: "connected",
} as const;
const item = { ...input, id: randomUUID() };
const account = () => Response.json({ id });
beforeEach(() => {
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false }));
});
afterEach(() => vi.unstubAllGlobals());

it("本人面板合计全部联系方式，其他窗口换号后先收起，再撤掉旧内容", async () => {
  const update = vi.fn(),
    checking = vi.fn();
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(Response.json(codes))
    .mockResolvedValueOnce(Response.json({ items: [item] }))
    .mockResolvedValueOnce(account())
    .mockResolvedValueOnce(Response.json({ id: randomUUID() }));
  vi.stubGlobal("fetch", fetch);
  const stop = watchDirectory(id, { update, checking });
  await vi.waitFor(() =>
    expect(update).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: { items: [item], codes } }),
    ),
  );
  const { data, owner } = update.mock.calls.at(-1)![0];
  expect(contactCount(data)).toBe(2);
  window.dispatchEvent(Object.assign(new Event("storage"), { key: "jiaoji-account-updated" }));
  expect(checking).toHaveBeenLastCalledWith(true);
  await vi.waitFor(() => expect(owner.signal.aborted).toBe(true));
  const result = update.mock.calls.at(-1)![0];
  expect(result.data).toBeUndefined();
  expect(result.error).toContain("账号");
  await expect(saveTextContact(owner, input)).rejects.toThrow();
  expect(fetch.mock.calls.every(([, init]) => init?.method === "GET")).toBe(true);
  stop();
});

it("新建文字提交原来账号，换号后即使没有窗口通知也不会再写入", async () => {
  const owner = new PreviewAccount(id, vi.fn());
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(account())
    .mockResolvedValueOnce(Response.json(item))
    .mockResolvedValueOnce(account())
    .mockResolvedValueOnce(Response.json({ id: randomUUID() }));
  vi.stubGlobal("fetch", fetch);
  expect(await saveTextContact(owner, input)).toEqual(item);
  const [url, init] = fetch.mock.calls[1];
  expect(url).toBe("/api/me/contacts");
  expect(JSON.parse(String(init?.body))).toEqual({ ...input, expected_user_id: id });
  await expect(saveTextContact(owner, input)).rejects.toThrow();
  expect(fetch.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
});
