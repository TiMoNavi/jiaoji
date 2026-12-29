import { randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { saveCode } from "../src/home/contact-qrs";

const user = randomUUID();
const old = { kind: "wechat", legacy: true, revision: "legacy-1", audience: "owner" } as const;
const saved = { ...old, legacy: false, revision: "new-2", audience: "connected" } as const;
const settings = { user_id: user, items: [old] };
const next = { user_id: user, items: [saved] };
const signal = new AbortController().signal;
const file = new File(["demo"], "demo.png", { type: "image/png" });
function reply(...rows: unknown[]) {
  const fetch = vi.fn<typeof globalThis.fetch>();
  for (const row of rows) fetch.mockResolvedValueOnce(Response.json(row));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}
afterEach(() => vi.unstubAllGlobals());
it("旧图只在本人点让好友看到后开放，提交原图版本和本人编号，收到相符结果才报告成功", async () => {
  const fetch = reply(next, settings);
  const decision = { item: old, audience: "connected" } as const;
  await expect(saveCode(user, decision, signal)).resolves.toEqual(next);
  const [url, init] = fetch.mock.calls[0];
  expect(url).toBe("/api/me/contact-qrs/wechat");
  expect(init?.method).toBe("PATCH");
  expect(JSON.parse(String(init?.body))).toEqual({
    expected_user_id: user,
    revision: old.revision,
    audience: "connected",
  });
  await expect(saveCode(user, decision, signal)).rejects.toThrow("确认");
});
it("本人主页上传默认指定好友可见，替换前后均核对本人和当前设置", async () => {
  const fetch = reply(settings, {}, next);
  await expect(saveCode(user, { kind: "wechat", file }, signal)).resolves.toEqual(next);
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    "/api/me/contact-qrs/settings",
    "/api/me/contact-qrs/wechat?audience=connected&expected_user_id=" + user,
    "/api/me/contact-qrs/settings",
  ]);
  expect(fetch.mock.calls[1][1]).toMatchObject({ body: file, method: "PUT" });
});
it("登录账号变化或图片无效不能覆盖，删除后仍有记录时不能报成功", async () => {
  const fetch = reply({ ...settings, user_id: randomUUID() }, settings, {}, settings);
  await expect(saveCode(user, { kind: "wechat", file }, signal)).rejects.toThrow("账号");
  await expect(
    saveCode(user, { kind: "wechat", file: new File([], "bad.png") }, signal),
  ).rejects.toThrow("请选择");
  expect(fetch).toHaveBeenCalledOnce();
  await expect(saveCode(user, { kind: "wechat" }, signal)).rejects.toThrow("核对");
  expect(fetch.mock.calls[2][1]?.method).toBe("DELETE");
  expect(fetch.mock.calls[2][0]).toBe("/api/me/contact-qrs/wechat?expected_user_id=" + user);
});
