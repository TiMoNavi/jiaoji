import { FILE_MAX_BYTES } from "@jiaoji/schema";
import { afterEach, expect, it, vi } from "vitest";
import { download } from "../src/service/download";

const storage = "https://store.invalid/checked";
const metadata = { name: "河岸说明.txt", size: 4 };
const signal = new AbortController().signal;
const get = () => download(storage, metadata, signal);
afterEach(() => vi.unstubAllGlobals());

it("只作附件下载，丢弃存储转发头，不把内网地址留在响应里", async () => {
  const fetch = vi.fn(
    async () =>
      new Response("test", { headers: { "content-type": "text/html", "set-cookie": "ignore=1" } }),
  );
  vi.stubGlobal("fetch", fetch);
  const result = await get();
  expect(await result.text()).toBe("test");
  expect(result.headers.get("content-disposition")).toContain("attachment; filename*=");
  expect(result.headers.get("content-type")).toBe("application/octet-stream");
  expect(result.headers.get("content-length")).toBe("4");
  expect(result.headers.get("set-cookie")).toBeNull();
  expect([...result.headers.values()].join(" ")).not.toContain("store.invalid");
  expect(fetch).toHaveBeenCalledWith(
    expect.any(URL),
    expect.objectContaining({ redirect: "error", signal: expect.any(AbortSignal) }),
  );
});

it("内网中断、跳转和错误大小不把错误页发送给用户", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal("fetch", fetch);
  fetch.mockRejectedValueOnce(new TypeError("连接失败"));
  fetch.mockResolvedValueOnce(
    new Response(null, { status: 302, headers: { location: "https://other.invalid" } }),
  );
  fetch.mockResolvedValueOnce(new Response("test", { headers: { "content-length": "999" } }));
  fetch.mockResolvedValueOnce(new Response("test", { headers: { "content-encoding": "gzip" } }));
  for (let i = 0; i < 4; i += 1) await expect(get()).rejects.toMatchObject({ code: "unavailable" });
  await expect(
    download(storage, { ...metadata, size: FILE_MAX_BYTES + 1 }, signal),
  ).rejects.toMatchObject({ code: "unavailable" });
  expect(fetch).toHaveBeenCalledTimes(4);
});

it.each(["a", "12345"])(
  "存储未声明大小也检查实际字节数，过短过长均中断下载（%s）",
  async (body) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(body)),
    );
    const result = await get();
    await expect(result.arrayBuffer()).rejects.toThrow("暂时无法下载");
  },
);
