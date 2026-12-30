import { afterEach, expect, it, vi } from "vitest";
import { fetchVisitorPage, fetchVisitorImage, readWindowAvatar } from "../src/profile";

afterEach(() => vi.unstubAllGlobals());

it("站点和导出统一匿名、无缓存、有时限，禁止跳转到别处", async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ profile: { owner: { handle: "bridge" } }, viewer: "anyone" }),
    )
    .mockResolvedValueOnce(
      Response.json({ profile: { owner: { handle: "bridge" } }, viewer: "anyone" }),
    )
    .mockResolvedValueOnce(new Response("img", { headers: { "Content-Type": "image/png" } }));
  vi.stubGlobal("fetch", request);
  await fetchVisitorPage("bridge", "http://127.0.0.1:4200");
  await fetchVisitorPage("bridge");
  const image = await fetchVisitorImage("/avatars/default-circle.png");
  expect(image?.type).toBe("image/png");
  expect(request.mock.calls.map(([path]) => path)).toEqual([
    "http://127.0.0.1:4200/api/profiles/bridge/page",
    "/api/profiles/bridge/page",
    "/avatars/default-circle.png",
  ]);
  for (const [, options] of request.mock.calls) {
    expect(options).toMatchObject({
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal: expect.any(AbortSignal),
    });
    expect(options.headers).toBeUndefined();
  }
});

it.each([401, 403, 404])(
  "不可访问的公开版按不存在处理，不使用服务器的错误正文 %s",
  async (status) => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(Response.json({ error: { message: "内部提示" } }, { status })),
    );
    expect(await fetchVisitorPage("bridge")).toBeNull();
  },
);

it("服务端失败与无权查看分开，未知内容或不可读图片不可用", async () => {
  const request = vi
    .fn()
    .mockRejectedValueOnce(new Error("fake failure"))
    .mockResolvedValueOnce(new Response("broken", { status: 503 }))
    .mockResolvedValueOnce(Response.json({ profile: {}, viewer: "event" }))
    .mockResolvedValueOnce(
      new Response("<svg/>", { headers: { "Content-Type": "image/svg+xml" } }),
    );
  vi.stubGlobal("fetch", request);
  await expect(fetchVisitorPage("bridge")).rejects.toThrow("暂时");
  await expect(fetchVisitorPage("bridge")).rejects.toThrow("暂时");
  expect(await fetchVisitorPage("bridge")).toBeNull();
  expect(await fetchVisitorImage("/avatars/default-circle.png")).toBeNull();
});

it.each([
  "/avatars/default-rect.png?from=private",
  "/avatars/portrait.jpg",
  "/avatars/../private.png",
  "/api/me/profile/media/demo",
  "https://other.invalid/photo",
  "/api/avatars/bridge",
  "/api/profiles/bridge/media/demo?event_id=1",
  "//other.invalid/avatars/default-circle.png",
])("无可用匿名地址不发出图片请求 %s", async (path) => {
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  expect(await fetchVisitorImage(path)).toBeNull();
  expect(request).not.toHaveBeenCalled();
});

it.each(["default-rect", "default-square", "contact-hi"])(
  "长图使用内置插图时也不携带登录态和来源地址 %s",
  async (asset) => {
    const request = vi
      .fn()
      .mockResolvedValue(new Response("示例", { headers: { "Content-Type": "image/png" } }));
    vi.stubGlobal("fetch", request);
    const path = `/avatars/${asset}.png`;
    expect((await fetchVisitorImage(path))?.type).toBe("image/png");
    expect(request).toHaveBeenCalledWith(
      path,
      expect.objectContaining({ credentials: "omit", referrerPolicy: "no-referrer" }),
    );
  },
);

it("窗口仅由主页读取同站头像，拒绝外站、非头像、其他格式和超大图片", async () => {
  const jpeg = (value: BlobPart) =>
    new Response(value, { headers: { "content-type": "image/jpeg" } });
  const get = vi
    .fn()
    .mockResolvedValueOnce(jpeg("data"))
    .mockResolvedValueOnce(new Response("other"))
    .mockResolvedValueOnce(jpeg(new Uint8Array(1048577)));
  vi.stubGlobal("fetch", get);
  const file = "/api/avatars/bridge?v=2";
  const read = (path: string) => readWindowAvatar(path, new AbortController().signal);
  for (const target of [
    "https://else.invalid" + file,
    "/api/account/me",
    "/avatars/default-circle.png",
  ])
    await expect(read(target)).rejects.toThrow("未能核对");
  expect(get).not.toHaveBeenCalled();
  expect((await read(file)).size).toBe(4);
  expect(get).toHaveBeenCalledWith(
    file,
    expect.objectContaining({
      mode: "same-origin",
      redirect: "error",
      cache: "no-store",
      signal: expect.any(AbortSignal),
    }),
  );
  await expect(read(file)).rejects.toThrow("未能核对");
  await expect(read(file)).rejects.toThrow("头像过大");
});

it.each(["image/jpeg", "image/webp", "image/png"])(
  "已获准的小图支持后端头像格式 %s",
  async (type) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("data", { headers: { "Content-Type": type } })),
    );
    const data = await readWindowAvatar("/api/avatars/bridge?v=2", new AbortController().signal);
    expect(data.type).toBe(type);
  },
);
