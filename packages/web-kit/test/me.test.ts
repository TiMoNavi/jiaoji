import { randomUUID } from "node:crypto";
import { afterEach, expect, test, vi } from "vitest";
import { AUDIENCE_NAME, CONTACT_AUDIENCE_OPTIONS, contactsApi } from "../src/lib/me";

test("联系方式展示范围保留基础名称，可见只加一次", () => {
  expect(AUDIENCE_NAME.connected).toBe("好友");
  expect(CONTACT_AUDIENCE_OPTIONS).toEqual([
    { value: "owner", label: "只有我可见" },
    { value: "connected", label: "好友可见" },
    { value: "event", label: "同一场活动的人可见" },
    { value: "public", label: "所有登录用户可见" },
  ]);
});

afterEach(() => vi.unstubAllGlobals());

test("新增绑定打开面板的账号，预期账号无效时不写入", async () => {
  const user = randomUUID();
  const input = {
    kind: "email",
    value: "person@example.test",
    label: "",
    audience: "connected",
  } as const;
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(Response.json({ ...input, id: randomUUID() }));
  vi.stubGlobal("fetch", fetch);
  await contactsApi.add(input, user);
  expect(() => contactsApi.add(input, "")).toThrow("账号");
  expect(fetch).toHaveBeenCalledOnce();
  expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({
    ...input,
    expected_user_id: user,
  });
});
