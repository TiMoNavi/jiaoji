import { afterEach, expect, it, vi } from "vitest";
import { api, ApiFailure, loginUrl } from "@jiaoji/feature-event/api";
import { uploadImage } from "@jiaoji/feature-event/plaza-api";
import { fetchPersonDetail } from "@jiaoji/feature-discovery/fetch-detail";
import { uploadAvatar } from "@jiaoji/web-kit/lib/me";
import { uploadFile } from "@jiaoji/web-kit/lib/materials";
import { deleteThread } from "@jiaoji/web-kit/lib/threads";

afterEach(() => {
  vi.unstubAllGlobals();
});

function intercept() {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  return request;
}

it("同源 GET 不发请求体，登录后回原地址", async () => {
  const request = intercept().mockResolvedValue(Response.json({ ok: true }));
  expect(await api("/me")).toEqual({ ok: true });
  expect(request).toHaveBeenCalledWith("/api/me", {
    method: "GET",
    signal: undefined,
    cache: "no-store",
  });
  expect(loginUrl("/e/ABC?from=a&v=2")).toBe("/login?return_to=%2Fe%2FABC%3Ffrom%3Da%26v%3D2");
});

it("写入区分 JSON、原始文件和空响应", async () => {
  const request = intercept()
    .mockResolvedValueOnce(Response.json({ ok: true }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  await api("/events", "PATCH", { name: "小展" });
  const body = new Blob(["image"]);
  expect(await api("/photo", "PUT", body)).toBeUndefined();
  expect(request.mock.calls[0]).toEqual([
    "/api/events",
    {
      method: "PATCH",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: '{"name":"小展"}',
    },
  ]);
  expect(request.mock.calls[1]).toEqual(["/api/photo", { method: "PUT", cache: "no-store", body }]);
});

it("拒绝、服务异常和断网保留原来的错误类型和提示，允许重试", async () => {
  const request = intercept()
    .mockResolvedValueOnce(
      Response.json({ error: { code: "forbidden", message: "不能提交" } }, { status: 403 }),
    )
    .mockResolvedValueOnce(new Response("error", { status: 502 }))
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(Response.json({ ok: true }));
  await expect(api("/test")).rejects.toMatchObject({ code: "forbidden", message: "不能提交" });
  await expect(api("/test")).rejects.toBeInstanceOf(ApiFailure);
  await expect(api("/test")).rejects.toMatchObject({
    code: "network",
    message: "网络连接失败，请稍后再试",
  });
  await expect(api("/test")).resolves.toEqual({ ok: true });
  expect(request).toHaveBeenCalledTimes(4);
});

it("外部取消透传，向调用方报告超时", async () => {
  const request = intercept().mockRejectedValue(new DOMException("cancel", "AbortError"));
  const signal = AbortSignal.abort();
  await expect(api("/test", "GET", undefined, signal)).rejects.toMatchObject({
    code: "network",
    message: "请求超时，请稍后重试",
  });
  expect(request.mock.calls[0][1]?.signal).toBe(signal);
});

it("个人详情编码路径与对话参数，保留身份和取消信号", async () => {
  const request = intercept()
    .mockResolvedValueOnce(Response.json({ id: "a/b" }))
    .mockResolvedValueOnce(new Response(null, { status: 403 }));
  const { signal } = new AbortController();
  await expect(fetchPersonDetail("a/b", "1 +?", { signal })).resolves.toEqual({ id: "a/b" });
  expect(request.mock.calls[0]).toEqual([
    "/api/match/people/a%2Fb?conversation=1%20%2B%3F",
    { credentials: "include", signal },
  ]);
  await expect(fetchPersonDetail("unavailable")).rejects.toThrow("暂时打不开这个人的详情");
});

it("头像只在成功后通知刷新，广场图附加宽高，两种上传都是原始 JPEG", async () => {
  const request = intercept()
    .mockResolvedValueOnce(Response.json({ avatar_version: 2 }))
    .mockResolvedValueOnce(Response.json({ id: "photo" }))
    .mockResolvedValueOnce(new Response(null, { status: 413 }));
  const setItem = vi.fn();
  vi.stubGlobal("localStorage", { setItem });
  vi.stubGlobal("window", { dispatchEvent: vi.fn() });
  const blob = new Blob(["jpeg"]);
  await uploadAvatar(blob);
  expect(setItem).toHaveBeenCalledWith("jiaoji-avatar-v", "2");
  await uploadImage("party", { blob, width: 320, height: 240 });
  for (const [index, url, method] of [
    [0, "/api/me/avatar", "PUT"],
    [1, "/api/events/party/images?w=320&h=240", "POST"],
  ] as const) {
    expect(request.mock.calls[index]).toEqual([
      url,
      {
        method,
        cache: "no-store",
        headers: { "Content-Type": "image/jpeg" },
        body: blob,
        signal: expect.any(AbortSignal),
      },
    ]);
  }
  await expect(uploadAvatar(blob)).rejects.toThrow("上传失败");
  expect(setItem).toHaveBeenCalledTimes(1);
});

it("删除对话先清本机，服务器离线也不阻塞", () => {
  const request = intercept().mockRejectedValue(new Error("offline"));
  const removeItem = vi.fn();
  vi.stubGlobal("localStorage", { setItem: vi.fn(), getItem: () => null, removeItem });
  vi.stubGlobal("window", { dispatchEvent: vi.fn() });
  deleteThread("self", "a/b");
  expect(removeItem).toHaveBeenCalledWith("jiaoji-agent-thread:a/b");
  expect(request).toHaveBeenCalledWith("/api/conversations/a%2Fb", { method: "DELETE" });
});

function uploadTicket() {
  return intercept()
    .mockResolvedValueOnce(
      Response.json({
        material: { id: "doc" },
        upload: { url: "/store", fields: { key: "demo" } },
      }),
    )
    .mockResolvedValueOnce(Response.json({}));
}

function uploadTransport(succeed: boolean) {
  const open = vi.fn(),
    sent = vi.fn();
  vi.stubGlobal(
    "XMLHttpRequest",
    class {
      upload = { onprogress: (_event: Partial<ProgressEvent>) => {} };
      timeout = 0;
      status = 204;
      onload = () => {};
      ontimeout = () => {};
      open = open;
      send(form: FormData) {
        sent(form, this.timeout);
        this.upload.onprogress({ lengthComputable: true, loaded: 3, total: 4 });
        if (succeed) this.onload();
        else this.ontimeout();
      }
    },
  );
  return { open, sent };
}

it("直传带签发字段和文件名，进度按比例回报，完成后才通知解析", async () => {
  const request = uploadTicket(),
    { open, sent } = uploadTransport(true),
    progress = vi.fn();
  await expect(uploadFile(new File(["resume"], "资料.pdf"), progress)).resolves.toBe("doc");
  expect(open).toHaveBeenCalledWith("POST", "/store");
  const [form, timeout] = sent.mock.calls[0];
  expect(timeout).toBe(120_000);
  expect(form.get("key")).toBe("demo");
  expect(form.get("file").name).toBe("资料.pdf");
  expect(progress).toHaveBeenCalledWith(0.75);
  expect(request.mock.calls[1]).toMatchObject(["/api/materials/doc/complete", { method: "POST" }]);
});
it("直传超时只撤回本次未完成记录", async () => {
  const request = uploadTicket();
  uploadTransport(false);
  await expect(uploadFile(new File(["resume"], "资料.pdf"), vi.fn())).rejects.toThrow("上传超时");
  expect(request.mock.calls[1]).toMatchObject(["/api/materials/doc", { method: "DELETE" }]);
});
