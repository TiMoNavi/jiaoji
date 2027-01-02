import { afterEach, expect, it, vi } from "vitest";
import {
  ApiFailure,
  fetchInvite,
  fetchLabState,
  postAttachment,
  posterBackground,
  sendIntroductionRequest,
} from "../src";

function intercept() {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  return request;
}
afterEach(() => {
  vi.unstubAllGlobals();
});

it("分享元数据没有 Cookie，访问活动时只附带当前会话，缓存互不复用", async () => {
  const origin = "https://local.invalid";
  const request = intercept().mockResolvedValue(Response.json({}));
  await fetchInvite(origin, "a/b+");
  await fetchInvite(origin, "a/b+", "user=demo");
  expect(request.mock.calls).toEqual([
    [origin + "/api/invites/a%2Fb%2B", { cache: "no-store" }],
    [origin + "/api/invites/a%2Fb%2B", { headers: { cookie: "user=demo" }, cache: "no-store" }],
  ]);
});
it("失效邀请和接口暂不可用仍能分开处理", async () => {
  intercept()
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockRejectedValueOnce(new Error("offline"));
  await expect(fetchInvite("https://local.invalid", "expired")).resolves.toMatchObject({
    status: 404,
  });
  await expect(fetchInvite("https://local.invalid", "offline", "")).resolves.toBeNull();
});
it("本人发出介绍时带登录身份且只发目标和留言，失败回显原因", async () => {
  const request = intercept().mockResolvedValueOnce(
    Response.json({ error: { message: "介绍已发送" } }, { status: 409 }),
  );
  await expect(sendIntroductionRequest("abc", "一起聊聊")).rejects.toThrow("介绍已发送");
  expect(request.mock.calls[0]).toEqual([
    "/api/contacts/requests",
    {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ target_id: "abc", message: "一起聊聊" }),
    },
  ]);
});
it("项目附件原样直传给签发地址，失败可由原错误类捕获", async () => {
  const request = intercept().mockResolvedValue(new Response(null, { status: 409 }));
  const ticket = { url: "/storage", fields: { id: "abc" } };
  const file = new File(["hello"], "计划.txt");
  await expect(postAttachment(ticket, file)).rejects.toBeInstanceOf(ApiFailure);
  const [path, options] = request.mock.calls[0]!;
  expect(path).toBe("/storage");
  expect(options?.method).toBe("POST");
  const form = options?.body as FormData;
  expect(form.get("id")).toBe("abc");
  expect((form.get("file") as File).name).toBe(file.name);
});
it("海报背景读出原二进制，失败不继续导出", async () => {
  intercept()
    .mockResolvedValueOnce(new Response(new Blob(["demo"])))
    .mockResolvedValueOnce(new Response(null, { status: 404 }));
  expect(await (await posterBackground("/poster")).text()).toBe("demo");
  await expect(posterBackground("/poster")).rejects.toThrow("无法读取背景图");
});
it("实验台不缓存，附超时信号并返回失败状态", async () => {
  const request = intercept().mockResolvedValueOnce(new Response(null, { status: 503 }));
  await expect(fetchLabState("/state")).rejects.toThrow("实验台返回 503");
  expect(request.mock.calls[0]).toEqual([
    "/state",
    { cache: "no-store", signal: expect.any(AbortSignal) },
  ]);
});
