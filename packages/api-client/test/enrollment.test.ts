import { afterEach, expect, it, vi } from "vitest";
import { api } from "../src";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("报名邀请只带到指定请求，GET 不传正文，提交保留 JSON 类型", async () => {
  const send = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({}));
  vi.stubGlobal("fetch", send);
  const path = "/events/demo/roster/form/mine";
  await api(path, "GET", undefined, undefined, "AZ842Q");
  await api(path + "/submit", "POST", { version: 1 }, undefined, "AZ842Q");
  await api(path);
  const [read, write, other] = send.mock.calls;
  expect(read).toEqual([
    "/api" + path,
    expect.objectContaining({ method: "GET", headers: { "X-Invite-Code": "AZ842Q" } }),
  ]);
  expect(read?.[1]?.body).toBeUndefined();
  expect(write?.[1]?.headers).toEqual({
    "X-Invite-Code": "AZ842Q",
    "Content-Type": "application/json",
  });
  expect(other?.[1]?.headers).toBeUndefined();
});

it("名单直通缺答卷可按明确信号处理，其他冲突不进入报名表", async () => {
  const send = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", send);
  for (const required of [true, false, "true", undefined]) {
    const error = {
      code: "conflict",
      message: "请核对报名状态",
      details: { registration_required: required },
    };
    send.mockResolvedValueOnce(Response.json({ error }, { status: 409 }));
    await expect(api("/roster/claim", "POST", {})).rejects.toMatchObject({
      code: "conflict",
      registrationRequired: required === true,
    });
  }
});
